using Autodesk.AutoCAD.DatabaseServices;

namespace KJLBridge.Handlers;

/// <summary>POST /v1/cad/layers/fetch — all layers of the active drawing.</summary>
public sealed class FetchLayersHandler : ICadCommandHandler
{
    private readonly CadRuntime _runtime;
    public FetchLayersHandler(CadRuntime runtime) => _runtime = runtime;

    public string Route => "cad/layers/fetch";
    public string Method => "POST";

    public Task<object> ExecuteAsync(JsonBody body)
        => _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
            var layers = new List<object>();

            using var tr = db.TransactionManager.StartTransaction();
            var lt = (LayerTable)tr.GetObject(db.LayerTableId, OpenMode.ForRead);
            foreach (ObjectId id in lt)
            {
                if (tr.GetObject(id, OpenMode.ForRead) is not LayerTableRecord ltr) continue;
                string linetypeName = "Continuous";
                if (!ltr.LinetypeObjectId.IsNull
                    && tr.GetObject(ltr.LinetypeObjectId, OpenMode.ForRead) is LinetypeTableRecord ltt)
                {
                    linetypeName = ltt.Name;
                }

                layers.Add(new
                {
                    name = ltr.Name,
                    color = ltr.Color.ColorIndex.ToString(),
                    linetype = linetypeName,
                    lineweight = "Default",
                    isPlottable = ltr.IsPlottable,
                    isFrozen = ltr.IsFrozen,
                    isLocked = ltr.IsLocked,
                    visible = !ltr.IsOff
                });
            }
            tr.Commit();
            return layers;
        });
}

/// <summary>POST /v1/cad/layers/apply — create/update layers from a definition list.</summary>
public sealed class ApplyLayersHandler : ICadCommandHandler
{
    private readonly CadRuntime _runtime;
    public ApplyLayersHandler(CadRuntime runtime) => _runtime = runtime;

    public string Route => "cad/layers/apply";
    public string Method => "POST";

    public Task<object> ExecuteAsync(JsonBody body)
    {
        var layers = body.GetArray("layers");
        if (layers.Count == 0)
            throw new ApiException(400, "Aucun calque fourni.");

        return _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
            var applied = new List<string>();

            using var tr = db.TransactionManager.StartTransaction();
            var lt = (LayerTable)tr.GetObject(db.LayerTableId, OpenMode.ForWrite);
            var ltt = (LinetypeTable)tr.GetObject(db.LinetypeTableId, OpenMode.ForRead);

            foreach (var layDef in layers)
            {
                var name = layDef.GetString("name").Trim();
                if (string.IsNullOrEmpty(name)) continue;

                LayerTableRecord ltr;
                if (lt.Has(name))
                {
                    ltr = (LayerTableRecord)tr.GetObject(lt[name], OpenMode.ForWrite);
                }
                else
                {
                    ltr = new LayerTableRecord { Name = name };
                    lt.Add(ltr);
                    tr.AddNewlyCreatedDBObject(ltr, true);
                }

                var layColorStr = layDef.GetString("color");
                if (!string.IsNullOrEmpty(layColorStr))
                {
                    var parsedLayerColor = CadHelpers.ParseCadEntityColor(layColorStr);
                    if (parsedLayerColor != null)
                        ltr.Color = parsedLayerColor;
                    else
                    {
                        int colorIdx = layDef.GetInt("color", 7);
                        ltr.Color = Autodesk.AutoCAD.Colors.Color.FromColorIndex(
                            Autodesk.AutoCAD.Colors.ColorMethod.ByAci,
                            (short)CadHelpers.Clamp(colorIdx, 1, 255));
                    }
                }

                var ltype = layDef.GetString("linetype");
                if (!string.IsNullOrEmpty(ltype) && ltt.Has(ltype))
                    ltr.LinetypeObjectId = ltt[ltype];

                if (layDef.Has("isFrozen") && ltr.ObjectId != db.Clayer)
                    ltr.IsFrozen = layDef.GetBool("isFrozen");
                if (layDef.Has("isLocked"))
                    ltr.IsLocked = layDef.GetBool("isLocked");
                if (layDef.Has("visible"))
                    ltr.IsOff = !layDef.GetBool("visible", true);
                if (layDef.Has("isPlottable"))
                    ltr.IsPlottable = layDef.GetBool("isPlottable", true);

                applied.Add(name);
            }

            tr.Commit();
            return new { success = true, applied };
        });
}
}
