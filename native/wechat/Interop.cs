// Build-time only. Generate the COM bindings from the installed Windows SDK
// runtime type library. No registration and no third-party binaries.
using System;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
class Interop : ITypeLibImporterNotifySink {
    [DllImport("oleaut32.dll", CharSet=CharSet.Unicode, PreserveSig=false)]
    static extern void LoadTypeLibEx(string path, int regkind, [MarshalAs(UnmanagedType.Interface)] out object library);
    public void ReportEvent(ImporterEventKind kind,int code,string msg) {}
    public Assembly ResolveRef(object library) { throw new InvalidOperationException("Unknown type library reference"); }
    static void Main() {
        object lib;
        LoadTypeLibEx(Path.Combine(Environment.SystemDirectory,"UIAutomationCore.dll"),2,out lib);
        var converter = new TypeLibConverter();
        var assembly = converter.ConvertTypeLibToAssembly(lib,"ShibanUIA.dll",
            TypeLibImporterFlags.ImportAsX64,new Interop(),null,null,"ShibanUIA",null);
        assembly.Save("ShibanUIA.dll");
    }
}
