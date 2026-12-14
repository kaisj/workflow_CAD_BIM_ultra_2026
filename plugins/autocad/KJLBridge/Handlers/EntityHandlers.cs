using Autodesk.AutoCAD.DatabaseServices;

namespace KJLBridge.Handlers;

/// <summary>Shared entity-type filter used by query_batch and selection.</summary>
internal static class EntityTypeMatcher
{
    public static bool Matches(Entity ent, string typeFilter)
    {
        if (string.IsNullOrEmpty(typeFilter) || typeFilter == "ALL") return true;
        return typeFilter switch
        {
            "POLYLINE" => ent is Polyline or Polyline2d or Polyline3d,
            "LINE" => ent is Line,
            "CIRCLE" => ent is Circle,
            "ARC" => ent is Arc,
            "POINT" => ent is DBPoint,
            "BLOCK" => ent is BlockReference,
            "TEXT" => ent is DBText or MText,
            "HATCH" => ent is Hatch,
            "DIMENSION" => ent is Dimension,
            "MLEADER" => ent is MLeader,
            "SPLINE" => ent is Spline,
            _ => string.Equals(ent.GetType().Name, typeFilter, StringComparison.OrdinalIgnoreCase)
        };
    }
}

/// <summary>POST /v1/cad/entities/query_batch — query drawing entities by layer/type/block.</summary>
public sealed class QueryBatchObjectsHandler : ICadCommandHandler
{
    private readonly CadRuntime _runtime;
    public QueryBatchObjectsHandler(CadRuntime runtime) => _runtime = runtime;

    public string Route => "cad/entities/query_batch";
    public string Method => "POST";

    public Task<object> ExecuteAsync(JsonBody body)
    {
        string layerFilter = body.GetString("layer").Trim();
        string typeFilter = body.GetString("entityType", "ALL").Trim().ToUpperInvariant();
        string blockFilter = body.GetString("blockName").Trim();
        int maxResults = CadHelpers.Clamp(body.GetInt("maxResults", 500), 10, 2000);

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
            var items = new List<object>();
            int totalMatched = 0;

            using var tr = db.TransactionManager.StartTransaction();
            var bt = (BlockTable)tr.GetObject(db.BlockTableId, OpenMode.ForRead);
            var ms = (BlockTableRecord)tr.GetObject(bt[BlockTableRecord.ModelSpace], OpenMode.ForRead);

            foreach (ObjectId entId in ms)
            {
                if (tr.GetObject(entId, OpenMode.ForRead) is not Entity ent || ent.IsErased)
                    continue;

                if (!string.IsNullOrEmpty(layerFilter)
                    && !CadHelpers.MatchesWildcardList(ent.Layer, layerFilter))
                    continue;

                if (!EntityTypeMatcher.Matches(ent, typeFilter))
                    continue;

                if (!string.IsNullOrEmpty(blockFilter))
                {
                    if (ent is not BlockReference br)
                        continue;
                    var effective = CadHelpers.GetEffectiveBlockName(br, tr, out _);
                    if (!CadHelpers.MatchesWildcardList(effective, blockFilter))
                        continue;
                }

                totalMatched++;
                if (items.Count < maxResults)
                    items.Add(CadHelpers.DescribeBatchEntity(ent, tr));
            }

            tr.Commit();
            return new
            {
                success = true,
                count = items.Count,
                totalMatched,
                truncated = totalMatched > items.Count,
                items
            };
        });
    }
}

/// <summary>POST /v1/cad/entities/batch_process — modify entities by handles (layer/color/linetype/lineweight/scale).</summary>
public sealed class BatchProcessObjectsHandler : ICadCommandHandler
{
    private readonly CadRuntime _runtime;
    public BatchProcessObjectsHandler(CadRuntime runtime) => _runtime = runtime;

    public string Route => "cad/entities/batch_process";
    public string Method => "POST";

    public Task<object> ExecuteAsync(JsonBody body)
    {
        var handles = body.GetArray("handles");
        if (handles.Count == 0)
            throw new ApiException(400, "Aucun handle d'objet fourni.");

        var layerName = body.GetString("layer").Trim();
        var newLayerColorStr = body.GetString("newLayerColor").Trim();
        var colorStr = body.GetString("color").Trim();
        var linetypeName = body.GetString("linetype").Trim();
        var lineweightStr = body.GetString("lineweight").Trim();
        double? targetLinetypeScale = null;
        if (body.Has("linetypeScale"))
        {
            var lts = body.GetDouble("linetypeScale");
            if (CadHelpers.IsFinite(lts) && lts > 0)
                targetLinetypeScale = lts;
        }

        var hasLayer = !string.IsNullOrEmpty(layerName);
        var hasColor = !string.IsNullOrEmpty(colorStr);
        var hasLinetype = !string.IsNullOrEmpty(linetypeName);
        var hasLineweight = !string.IsNullOrEmpty(lineweightStr);
        var hasLinetypeScale = targetLinetypeScale.HasValue;

        if (!hasLayer && !hasColor && !hasLinetype && !hasLineweight && !hasLinetypeScale)
            throw new ApiException(400, "Aucune modification à appliquer.");

        Autodesk.AutoCAD.Colors.Color? parsedColor = null;
        if (hasColor)
        {
            parsedColor = CadHelpers.ParseCadEntityColor(colorStr);
            if (parsedColor == null)
            {
                throw new ApiException(400,
                    $"Couleur invalide « {colorStr} » (utilisez ByLayer, ByBlock, ACI 1..255 ou #RRGGBB).");
            }
        }

        Autodesk.AutoCAD.DatabaseServices.LineWeight? targetLineweight = null;
        if (hasLineweight)
        {
            if (!Enum.TryParse<Autodesk.AutoCAD.DatabaseServices.LineWeight>(lineweightStr, true, out var lw))
                throw new ApiException(400, $"Épaisseur de ligne AutoCAD non reconnue : {lineweightStr}");
            targetLineweight = lw;
        }

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
            var results = new List<object>();
            var errorList = new List<object>();

            using var tr = db.TransactionManager.StartTransaction();
            var lt = (LayerTable)tr.GetObject(db.LayerTableId, OpenMode.ForRead);

            LayerTableRecord? targetLayer = null;
            if (hasLayer)
            {
                if (lt.Has(layerName))
                {
                    targetLayer = (LayerTableRecord)tr.GetObject(lt[layerName], OpenMode.ForRead);
                }
                else
                {
                    lt.UpgradeOpen();
                    targetLayer = new LayerTableRecord { Name = layerName };
                    if (int.TryParse(newLayerColorStr, out var layAci) && layAci >= 1 && layAci <= 255)
                        targetLayer.Color = Autodesk.AutoCAD.Colors.Color.FromColorIndex(
                            Autodesk.AutoCAD.Colors.ColorMethod.ByAci, (short)layAci);
                    lt.Add(targetLayer);
                    tr.AddNewlyCreatedDBObject(targetLayer, true);
                }
            }

            ObjectId? targetLinetypeId = null;
            if (hasLinetype)
            {
                var ltt = (LinetypeTable)tr.GetObject(db.LinetypeTableId, OpenMode.ForRead);
                if (!ltt.Has(linetypeName))
                {
                    try { db.LoadLineTypeFile(linetypeName, "acadiso.lin"); } catch { }
                    if (!ltt.Has(linetypeName))
                    {
                        try { db.LoadLineTypeFile(linetypeName, "acad.lin"); } catch { }
                    }
                }
                if (!ltt.Has(linetypeName))
                    throw new ApiException(404, $"Type de ligne « {linetypeName} » introuvable dans le dessin.");
                targetLinetypeId = ltt[linetypeName];
            }

            foreach (var handleEl in handles)
            {
                var handle = handleEl.AsString().Trim();
                if (string.IsNullOrEmpty(handle)) continue;

                try
                {
                    if (!CadHelpers.TryResolveHandle(db, handle, out var objectId))
                    {
                        errorList.Add(new { handle, error = "Handle non trouvé" });
                        continue;
                    }

                    var ent = tr.GetObject(objectId, OpenMode.ForWrite) as Entity;
                    if (ent == null || ent.IsErased)
                    {
                        errorList.Add(new { handle, error = "Objet non trouvé ou supprimé" });
                        continue;
                    }

                    var modifications = new List<string>();

                    if (targetLayer != null && ent.LayerId != targetLayer.ObjectId)
                    {
                        ent.LayerId = targetLayer.ObjectId;
                        modifications.Add($"calque: {layerName}");
                    }

                    if (parsedColor != null)
                    {
                        ent.Color = parsedColor;
                        modifications.Add($"couleur: {colorStr}");
                    }

                    if (targetLinetypeId.HasValue && ent.LinetypeId != targetLinetypeId.Value)
                    {
                        ent.LinetypeId = targetLinetypeId.Value;
                        modifications.Add($"type de ligne: {linetypeName}");
                    }

                    if (targetLineweight.HasValue && ent.LineWeight != targetLineweight.Value)
                    {
                        ent.LineWeight = targetLineweight.Value;
                        modifications.Add($"épaisseur: {lineweightStr}");
                    }

                    if (targetLinetypeScale.HasValue && Math.Abs(ent.LinetypeScale - targetLinetypeScale.Value) > 1e-6)
                    {
                        ent.LinetypeScale = targetLinetypeScale.Value;
                        modifications.Add($"échelle ligne: {targetLinetypeScale.Value:0.###}");
                    }

                    string? resBlockName = null;
                    if (ent is BlockReference resBr)
                        resBlockName = CadHelpers.GetEffectiveBlockName(resBr, tr, out _);
                    var (resX, resY, resZ) = CadHelpers.ExtractEntityAnchor(ent);

                    results.Add(new
                    {
                        handle,
                        entityType = ent.GetType().Name,
                        layer = ent.Layer,
                        color = CadHelpers.FormatEntityColor(ent.Color),
                        linetype = ent.Linetype,
                        lineweight = ent.LineWeight.ToString(),
                        linetypeScale = ent.LinetypeScale,
                        blockName = resBlockName,
                        x = resX,
                        y = resY,
                        z = resZ,
                        modifications,
                        message = modifications.Count == 0 ? "Déjà conforme (aucun changement)" : null
                    });
                }
                catch (Exception ex)
                {
                    errorList.Add(new { handle, error = ex.Message });
                }
            }

            tr.Commit();
            _runtime.RefreshSnapshot();

            return new
            {
                success = results.Count > 0 || errorList.Count == 0,
                processed = results.Count,
                errorCount = errorList.Count,
                results,
                errors = errorList
            };
        });
    }
}
