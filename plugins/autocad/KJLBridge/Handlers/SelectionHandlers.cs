using System.IO;
using Autodesk.AutoCAD.ApplicationServices;
using Autodesk.AutoCAD.Colors;
using Autodesk.AutoCAD.DatabaseServices;
using Autodesk.AutoCAD.EditorInput;
using Autodesk.AutoCAD.Geometry;

namespace KJLBridge.Handlers;

/// <summary>
/// POST /v1/cad/selection/select_by_criteria — select entities by
/// source (all/current_view/current_selection/zone/manual), filters
/// (types/layers/colors) and operation (replace/add/remove/invert/clear).
/// </summary>
public sealed class SelectByCriteriaHandler : ICadCommandHandler
{
    private readonly CadRuntime _runtime;
    public SelectByCriteriaHandler(CadRuntime runtime) => _runtime = runtime;

    public string Route => "cad/selection/select_by_criteria";
    public string Method => "POST";

    public Task<object> ExecuteAsync(JsonBody body)
    {
        var source = body.GetString("source", "all").Trim().ToLowerInvariant();
        var operation = body.GetString("operation", "replace").Trim().ToLowerInvariant();
        var highlight = body.GetBool("highlight", false);
        var expectedDocument = body.GetString("expectedDocument").Trim();

        var filters = ParseFilters(body);
        var zone = ParseZone(body);

        return _runtime.ExecuteInCommandContextAsync<object>(doc =>
        {
            CadHelpers.EnsureExpectedDocument(doc, expectedDocument);

            var ed = doc.Editor;
            var db = doc.Database;

            ObjectId[] sourceIds = source switch
            {
                "all" => GetAllEntityIds(db),
                "current_view" => GetCurrentViewEntityIds(doc, db),
                "current_selection" => GetCurrentSelectionIds(ed),
                "zone" => GetZoneEntityIds(doc, db, zone),
                "manual" => GetManualSelectionIds(ed),
                _ => throw new ApiException(400, $"Source de sélection non supportée: {source}")
            };

            var filteredIds = ApplyFilters(db, sourceIds, filters);
            var finalIds = ApplyOperation(ed, db, filteredIds, operation);

            if (highlight && finalIds.Length > 0)
                HighlightEntities(doc, finalIds);

            var items = new List<object>();
            using (var tr = db.TransactionManager.StartTransaction())
            {
                foreach (var id in finalIds)
                {
                    if (tr.GetObject(id, OpenMode.ForRead) is Entity ent && !ent.IsErased)
                        items.Add(DescribeSelectionEntity(ent, tr));
                }
                tr.Commit();
            }

            return new
            {
                success = true,
                source,
                operation,
                count = items.Count,
                totalMatched = filteredIds.Length,
                items
            };
        }, timeoutMs: 120000);
    }

    // ---------- sources ----------

    private static ObjectId[] GetAllEntityIds(Database db)
    {
        var ids = new List<ObjectId>();
        using (var tr = db.TransactionManager.StartTransaction())
        {
            var bt = (BlockTable)tr.GetObject(db.BlockTableId, OpenMode.ForRead);
            foreach (ObjectId btrId in bt)
            {
                if (tr.GetObject(btrId, OpenMode.ForRead) is BlockTableRecord btr && btr.IsLayout)
                {
                    foreach (ObjectId entId in btr)
                    {
                        if (tr.GetObject(entId, OpenMode.ForRead) is Entity ent && !ent.IsErased)
                            ids.Add(entId);
                    }
                }
            }
            tr.Commit();
        }
        return ids.ToArray();
    }

    private static ObjectId[] GetCurrentViewEntityIds(Document doc, Database db)
    {
        var ids = new List<ObjectId>();
        var view = doc.Editor.GetCurrentView();
        if (view == null) return ids.ToArray();

        double centerX = view.CenterPoint.X;
        double centerY = view.CenterPoint.Y;
        double height = view.Height;
        double width = view.Width;

        double minX = centerX - width / 2;
        double maxX = centerX + width / 2;
        double minY = centerY - height / 2;
        double maxY = centerY + height / 2;

        using (var tr = db.TransactionManager.StartTransaction())
        {
            var bt = (BlockTable)tr.GetObject(db.BlockTableId, OpenMode.ForRead);
            var ms = (BlockTableRecord)tr.GetObject(bt[BlockTableRecord.ModelSpace], OpenMode.ForRead);

            foreach (ObjectId entId in ms)
            {
                if (tr.GetObject(entId, OpenMode.ForRead) is Entity ent && !ent.IsErased)
                {
                    var ext = ent.GeometricExtents;
                    if (ext.MaxPoint.X >= minX && ext.MinPoint.X <= maxX &&
                        ext.MaxPoint.Y >= minY && ext.MinPoint.Y <= maxY)
                    {
                        ids.Add(entId);
                    }
                }
            }
            tr.Commit();
        }
        return ids.ToArray();
    }

    private static ObjectId[] GetCurrentSelectionIds(Editor ed)
    {
        var implied = ed.SelectImplied();
        if (implied.Status == PromptStatus.OK && implied.Value != null && implied.Value.Count > 0)
            return implied.Value.GetObjectIds();
        return CadHelpers.EmptyArray<ObjectId>();
    }

    private static ObjectId[] GetZoneEntityIds(Document doc, Database db, ZoneDefinition? zone)
    {
        if (zone == null || zone.Points.Count < 2)
            return CadHelpers.EmptyArray<ObjectId>();

        var ids = new List<ObjectId>();
        using (var tr = db.TransactionManager.StartTransaction())
        {
            var bt = (BlockTable)tr.GetObject(db.BlockTableId, OpenMode.ForRead);
            var ms = (BlockTableRecord)tr.GetObject(bt[BlockTableRecord.ModelSpace], OpenMode.ForRead);

            foreach (ObjectId entId in ms)
            {
                if (tr.GetObject(entId, OpenMode.ForRead) is Entity ent && !ent.IsErased)
                {
                    var ext = ent.GeometricExtents;
                    bool inZone = zone.Type switch
                    {
                        "window" => IsInWindow(ext, zone.Points[0], zone.Points[1]),
                        "crossing" => IsInCrossing(ext, zone.Points[0], zone.Points[1]),
                        "polygon" => IsInPolygon(ext, zone.Points),
                        _ => false
                    };
                    if (inZone) ids.Add(entId);
                }
            }
            tr.Commit();
        }
        return ids.ToArray();
    }

    private static ObjectId[] GetManualSelectionIds(Editor ed)
    {
        var opts = new PromptSelectionOptions
        {
            MessageForAdding = "\n[KJL Bridge] Sélectionnez les objets : "
        };
        var res = ed.GetSelection(opts);
        if (res.Status != PromptStatus.OK || res.Value == null || res.Value.Count == 0)
            return CadHelpers.EmptyArray<ObjectId>();
        return res.Value.GetObjectIds();
    }

    // ---------- filters & operations ----------

    private ObjectId[] ApplyFilters(Database db, ObjectId[] sourceIds, SelectionFilters filters)
    {
        var result = new List<ObjectId>();
        int count = 0;

        using (var tr = db.TransactionManager.StartTransaction())
        {
            foreach (var id in sourceIds)
            {
                if (tr.GetObject(id, OpenMode.ForRead) is not Entity ent || ent.IsErased)
                    continue;

                if (filters.EntityTypes.Count > 0 && !MatchesEntityTypes(ent, filters.EntityTypes))
                    continue;
                if (filters.Layers.Count > 0 && !MatchesLayers(ent.Layer, filters.Layers))
                    continue;
                if (!MatchesColor(ent, filters))
                    continue;

                result.Add(id);
                count++;
                if (count >= filters.MaxResults)
                    break;
            }
            tr.Commit();
        }

        return result.ToArray();
    }

    private ObjectId[] ApplyOperation(Editor ed, Database db, ObjectId[] filteredIds, string operation)
        => operation switch
        {
            "replace" => filteredIds,
            "add" => MergeWithCurrentSelection(ed, filteredIds),
            "remove" => RemoveFromCurrentSelection(ed, filteredIds),
            "invert" => InvertSelection(db, filteredIds),
            "clear" => CadHelpers.EmptyArray<ObjectId>(),
            _ => filteredIds
        };

    private ObjectId[] MergeWithCurrentSelection(Editor ed, ObjectId[] filteredIds)
    {
        var set = new HashSet<ObjectId>(GetCurrentSelectionIds(ed));
        foreach (var id in filteredIds) set.Add(id);
        return set.ToArray();
    }

    private ObjectId[] RemoveFromCurrentSelection(Editor ed, ObjectId[] filteredIds)
    {
        var current = GetCurrentSelectionIds(ed);
        var toRemove = new HashSet<ObjectId>(filteredIds);
        return current.Where(id => !toRemove.Contains(id)).ToArray();
    }

    private ObjectId[] InvertSelection(Database db, ObjectId[] filteredIds)
    {
        var all = GetAllEntityIds(db);
        var filteredSet = new HashSet<ObjectId>(filteredIds);
        return all.Where(id => !filteredSet.Contains(id)).ToArray();
    }

    // ---------- highlight (non-destructive, V1: tint only) ----------

    private static void HighlightEntities(Document doc, ObjectId[] ids)
    {
        var db = doc.Database;
        using (var tr = db.TransactionManager.StartTransaction())
        {
            foreach (var id in ids)
            {
                if (tr.GetObject(id, OpenMode.ForWrite) is Entity ent && !ent.IsErased)
                    ent.Color = Color.FromColorIndex(ColorMethod.ByAci, 1); // red tint
            }
            tr.Commit();
        }
    }

    // ---------- filters parsing ----------

    private static SelectionFilters ParseFilters(JsonBody body)
    {
        var filters = new SelectionFilters();

        if (body.TryGet("filters", out var filtersEl) && filtersEl.IsObject)
        {
            foreach (var typeEl in filtersEl.GetArray("entityTypes"))
            {
                var type = typeEl.AsString().Trim().ToUpperInvariant();
                if (!string.IsNullOrEmpty(type)) filters.EntityTypes.Add(type);
            }
            foreach (var layerEl in filtersEl.GetArray("layers"))
            {
                var layer = layerEl.AsString().Trim();
                if (!string.IsNullOrEmpty(layer)) filters.Layers.Add(layer);
            }
            foreach (var colorEl in filtersEl.GetArray("colors"))
            {
                if (!colorEl.IsObject) continue;
                var mode = colorEl.GetString("mode", "aci").Trim().ToLowerInvariant();
                switch (mode)
                {
                    case "aci":
                        int aci = colorEl.GetInt("value", -1);
                        if (aci >= 0) filters.AciColors.Add(aci);
                        break;
                    case "rgb":
                        filters.RgbColors.Add((colorEl.GetInt("r"), colorEl.GetInt("g"), colorEl.GetInt("b")));
                        break;
                    case "bylayer":
                        filters.IncludeByLayer = true;
                        break;
                    case "byblock":
                        filters.IncludeByBlock = true;
                        break;
                }
            }
            filters.MaxResults = CadHelpers.Clamp(filtersEl.GetInt("maxResults", 500), 10, 2000);
        }

        return filters;
    }

    private static ZoneDefinition? ParseZone(JsonBody body)
    {
        if (!body.TryGet("zone", out var zoneEl) || !zoneEl.IsObject)
            return null;

        var type = zoneEl.GetString("type", "window").Trim().ToLowerInvariant();
        var points = new List<Point2d>();

        if (zoneEl.TryGet("points", out var pointsEl) && pointsEl.IsArray)
        {
            foreach (var pointEl in pointsEl.Enumerate())
            {
                if (!pointEl.IsArray) continue;
                var coords = pointEl.Enumerate().ToArray();
                if (coords.Length >= 2)
                    points.Add(new Point2d(coords[0].AsDouble(), coords[1].AsDouble()));
            }
        }

        return new ZoneDefinition { Type = type, Points = points };
    }

    // ---------- matching ----------

    private static bool MatchesEntityTypes(Entity ent, List<string> types)
        => types.Any(t => EntityTypeMatcher.Matches(ent, t.ToUpperInvariant()));

    private static bool MatchesLayers(string entityLayer, List<string> patterns)
        => patterns.Any(p => CadHelpers.MatchesWildcardList(entityLayer, p));

    private static bool MatchesColor(Entity ent, SelectionFilters filters)
    {
        var color = ent.Color;

        if (filters.AciColors.Count == 0 && filters.RgbColors.Count == 0
            && !filters.IncludeByLayer && !filters.IncludeByBlock)
            return true;

        if (color.IsByLayer && filters.IncludeByLayer) return true;
        if (color.IsByBlock && filters.IncludeByBlock) return true;
        if (color.IsByAci && filters.AciColors.Contains((int)color.ColorIndex)) return true;

        if (!color.IsByLayer && !color.IsByBlock && !color.IsByAci)
        {
            var rgb = ((int)color.Red, (int)color.Green, (int)color.Blue);
            if (filters.RgbColors.Contains(rgb)) return true;
        }

        return false;
    }

    // ---------- entity description ----------

    private static object DescribeSelectionEntity(Entity ent, Transaction tr)
        => CadHelpers.DescribeBatchEntity(ent, tr);

    // ---------- zone geometry ----------

    private static bool IsInWindow(Extents3d ext, Point2d p1, Point2d p2)
    {
        double minX = Math.Min(p1.X, p2.X);
        double maxX = Math.Max(p1.X, p2.X);
        double minY = Math.Min(p1.Y, p2.Y);
        double maxY = Math.Max(p1.Y, p2.Y);

        return ext.MaxPoint.X >= minX && ext.MinPoint.X <= maxX
            && ext.MaxPoint.Y >= minY && ext.MinPoint.Y <= maxY;
    }

    private static bool IsInCrossing(Extents3d ext, Point2d p1, Point2d p2)
        => IsInWindow(ext, p1, p2); // V1 approximation, same as source

    private static bool IsInPolygon(Extents3d ext, List<Point2d> points)
    {
        foreach (var p in points)
        {
            if (ext.MinPoint.X <= p.X && p.X <= ext.MaxPoint.X
                && ext.MinPoint.Y <= p.Y && p.Y <= ext.MaxPoint.Y)
                return true;
        }
        return false;
    }

    // ---------- inner types ----------

    private class SelectionFilters
    {
        public List<string> EntityTypes { get; } = new();
        public List<string> Layers { get; } = new();
        public List<int> AciColors { get; } = new();
        public List<(int r, int g, int b)> RgbColors { get; } = new();
        public bool IncludeByLayer { get; set; }
        public bool IncludeByBlock { get; set; }
        public int MaxResults { get; set; } = 500;
    }

    private class ZoneDefinition
    {
        public string Type { get; set; } = "window";
        public List<Point2d> Points { get; set; } = new();
    }
}

/// <summary>
/// POST /v1/cad/selection/select_batch — return entities in the current
/// (or freshly requested) AutoCAD selection. Waits for user pick.
/// </summary>
public sealed class SelectBatchObjectsHandler : ICadCommandHandler
{
    private readonly CadRuntime _runtime;
    public SelectBatchObjectsHandler(CadRuntime runtime) => _runtime = runtime;

    public string Route => "cad/selection/select_batch";
    public string Method => "POST";

    public Task<object> ExecuteAsync(JsonBody body)
        => _runtime.ExecuteInCommandContextAsync<object>(doc =>
        {
            var ed = doc.Editor;
            ObjectId[] selectedIds = CadHelpers.EmptyArray<ObjectId>();

            var implied = ed.SelectImplied();
            if (implied.Status == PromptStatus.OK && implied.Value != null && implied.Value.Count > 0)
                selectedIds = implied.Value.GetObjectIds();

            if (selectedIds.Length == 0)
            {
                CadHelpers.BringAutoCADToFrontMaximized();
                var opts = new PromptSelectionOptions
                {
                    MessageForAdding = "\n[KJL Bridge] Sélectionnez les objets pour le traitement batch : "
                };
                var res = ed.GetSelection(opts);
                if (res.Status != PromptStatus.OK || res.Value == null || res.Value.Count == 0)
                    throw new ApiException(400, "Sélection AutoCAD annulée ou vide.");

                selectedIds = res.Value.GetObjectIds();
            }

            var items = new List<object>();
            using var tr = doc.Database.TransactionManager.StartTransaction();
            foreach (var objId in selectedIds)
            {
                if (tr.GetObject(objId, OpenMode.ForRead) is Entity ent && !ent.IsErased)
                    items.Add(CadHelpers.DescribeBatchEntity(ent, tr));
            }
            tr.Commit();

            return new
            {
                success = true,
                count = items.Count,
                items
            };
        }, timeoutMs: 180000);
}
