using System.IO;
using Autodesk.AutoCAD.ApplicationServices;
using Autodesk.AutoCAD.DatabaseServices;
using AcadApp = Autodesk.AutoCAD.ApplicationServices.Core.Application;

namespace KJLBridge.Handlers;

/// <summary>POST /v1/cad/document/stats — entity counts and drawing stats.</summary>
public sealed class DrawingStatsHandler : ICadCommandHandler
{
    private readonly CadRuntime _runtime;
    public DrawingStatsHandler(CadRuntime runtime) => _runtime = runtime;

    public string Route => "cad/document/stats";
    public string Method => "POST";

    public Task<object> ExecuteAsync(JsonBody body)
        => _runtime.InvokeOnCadThreadAsync<object>(doc =>
        {
            var db = doc.Database;
            int entities = 0;
            var xrefs = new List<object>();

            using var tr = db.TransactionManager.StartTransaction();
            var bt = (BlockTable)tr.GetObject(db.BlockTableId, OpenMode.ForRead);
            foreach (ObjectId btrId in bt)
            {
                if (tr.GetObject(btrId, OpenMode.ForRead) is not BlockTableRecord btr) continue;
                if (btr.IsLayout)
                {
                    foreach (ObjectId _ in btr) entities++;
                }
                if (btr.IsFromExternalReference)
                {
                    xrefs.Add(new { name = btr.Name, path = btr.PathName ?? "" });
                }
            }
            int blockCount = 0;
            foreach (ObjectId _ in bt) blockCount++;
            tr.Commit();

            return new
            {
                success = true,
                drawing = Path.GetFileName(doc.Name),
                entities,
                blocks = blockCount,
                xrefs
            };
        });
}

/// <summary>POST /v1/cad/document/activate — switch the active document by file name/path.</summary>
public sealed class ActivateDocumentHandler : ICadCommandHandler
{
    private readonly CadRuntime _runtime;
    public ActivateDocumentHandler(CadRuntime runtime) => _runtime = runtime;

    public string Route => "cad/document/activate";
    public string Method => "POST";

    public Task<object> ExecuteAsync(JsonBody body)
    {
        var target = body.GetString("file").Trim();
        if (string.IsNullOrEmpty(target))
            throw new ApiException(400, "Nom de dessin manquant.");

        return _runtime.InvokeOnCadThreadAsync<object>(_ =>
        {
            var dm = AcadApp.DocumentManager;
            var targetKey = CadHelpers.NormalizePathKey(target);

            foreach (Document doc in dm)
            {
                var docName = Path.GetFileName(doc.Name);
                var docPath = doc.Database?.Filename ?? doc.Name ?? "";
                var docKey = CadHelpers.NormalizePathKey(docPath);

                bool matches = string.Equals(target, docName, StringComparison.OrdinalIgnoreCase)
                    || (!string.IsNullOrEmpty(docKey) && string.Equals(targetKey, docKey, StringComparison.OrdinalIgnoreCase));

                if (!matches) continue;

                dm.MdiActiveDocument = doc;
                _runtime.RefreshSnapshot();

                return (object)new
                {
                    success = true,
                    active_document = docName,
                    document_path = docPath
                };
            }

            throw new ApiException(404, $"Dessin ouvert introuvable : {target}");
        }, requireDocument: false);
    }
}
