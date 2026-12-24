using System;
using System.IO;
using System.Diagnostics;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace Shiban {
    static class Host {
        const string App="com.shiban.wechat_search";
        const string Key=@"Software\Google\Chrome\NativeMessagingHosts\"+App;
        static readonly string Folder=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Shiban","WechatSearch");
        static readonly string Manifest=Path.Combine(Folder,App+".json");
        static readonly string Exe=Path.Combine(Folder,"ShibanWechat.exe");
        static readonly UTF8Encoding Utf8=new UTF8Encoding(false,true);
        static readonly JavaScriptSerializer Json=new JavaScriptSerializer{MaxJsonLength=800000,RecursionLimit=8};
        static bool IsId(string id){return Regex.IsMatch(id??"",@"\A[a-p]{32}\z");}
        static string Origin(string id){return "chrome-extension://"+id+"/";}
        static RegistryKey Current(){return RegistryKey.OpenBaseKey(RegistryHive.CurrentUser, RegistryView.Registry32);}
        static bool OwnRegistration(RegistryKey key) {
            using(var entry=key.OpenSubKey(Key))return entry==null||String.Equals(entry.GetValue(null) as string,Manifest,StringComparison.OrdinalIgnoreCase);
        }
        internal static void Install(string id,bool remove) {
            using(var root=Current()){
                if(!OwnRegistration(root))throw new Exception("存在其他安装路径，未覆盖。");
                if(remove){
                    root.DeleteSubKey(Key,false);
                    foreach(string file in new[]{Manifest,Exe,Path.Combine(Folder,"ShibanUIA.dll")})File.Delete(file);
                    return;
                }
                if(!IsId(id))throw new Exception("请复制拾版显示的 32 位扩展 ID。");
                Directory.CreateDirectory(Folder);
                foreach(string name in new[]{"ShibanUIA.dll","ShibanWechat.exe"}){
                    string source=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,name);
                    string target=Path.Combine(Folder,name);
                    if(!String.Equals(source,target,StringComparison.OrdinalIgnoreCase))File.Copy(source,target,true);
                }
                File.WriteAllText(Manifest,Json.Serialize(new{name=App,description="Shiban WeChat search",path=Exe,type="stdio",allowed_origins=new[]{Origin(id)}}),Utf8);
                using(var entry=root.CreateSubKey(Key))entry.SetValue("",Manifest,RegistryValueKind.String);
            }
            Verify(id);
        }
        public class Probe {public int version;public string code;}
        // Called only by the installer. Never launch a path taken from the
        // registry or the manifest, and never dispatch a search as a probe.
        internal static void Verify(string id) {
            if(!IsId(id))throw new Exception("请粘贴当前拾版窗口中的 32 位扩展 ID。");
            using(var root=Current())
            using(var key=root.OpenSubKey(Key)){
                if(key==null||!String.Equals(key.GetValue(null) as string,Manifest,StringComparison.OrdinalIgnoreCase))
                    throw new Exception("WX-02 · 当前用户的 Chrome 登记缺失或路径不符。");
            }
            Registration info;
            try{info=Json.Deserialize<Registration>(File.ReadAllText(Manifest,Utf8));}
            catch{throw new Exception("WX-02 · 无法读取助手登记文件。请安装或更新。");}
            if(info==null||info.name!=App||info.type!="stdio"||
                !String.Equals(info.path,Exe,StringComparison.OrdinalIgnoreCase))
                throw new Exception("WX-02 · 助手登记文件不完整。请安装或更新。");
            if(info.allowed_origins==null||info.allowed_origins.Length!=1||info.allowed_origins[0]!=Origin(id))
                throw new Exception("WX-03 · 输入的扩展 ID 和当前绑定不一致。请核对后点「安装或更新」。");
            foreach(string name in new[]{"ShibanWechat.exe","ShibanUIA.dll"}){
                string source=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,name);
                string installed=Path.Combine(Folder,name);
                if(!File.Exists(source)||!File.Exists(installed))
                    throw new Exception("WX-02 · 缺少 "+name+"。请重新完整解压并安装。");
                if(new FileInfo(source).Length!=new FileInfo(installed).Length||
                    !System.Linq.Enumerable.SequenceEqual(File.ReadAllBytes(source),File.ReadAllBytes(installed)))
                    throw new Exception("WX-10 · 运行的安装包和已安装文件不同。请使用最新版安装包更新。");
            }
            var start=new ProcessStartInfo(Exe,Origin(id)+" --parent-window=0"){
                UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=Folder,
                RedirectStandardInput=true,RedirectStandardOutput=true
            };
            using(var probe=new Process{StartInfo=start}){
                try{if(!probe.Start())throw new Exception();}
                catch{throw new Exception("WX-04 · 无法启动已安装的助手。请检查设备策略。");}
                try{
                    var body=Utf8.GetBytes(Json.Serialize(new{version=1,command="ping"}));
                    var stdin=probe.StandardInput.BaseStream;
                    stdin.Write(BitConverter.GetBytes(body.Length),0,4);
                    stdin.Write(body,0,body.Length);
                    stdin.Flush();
                }catch{throw new Exception("WX-06 · 无法发送本机测试消息。");}
                if(!probe.WaitForExit(6500))throw new Exception("WX-09 · 本机通信超时。");
                if(probe.ExitCode!=0)throw new Exception("WX-05 · 助手提前退出，退出码 "+probe.ExitCode+"。");
                try{
                    var stdout=probe.StandardOutput.BaseStream;
                    var payload=Bytes(stdout,BitConverter.ToInt32(Bytes(stdout,4),0));
                    var result=Json.Deserialize<Probe>(Utf8.GetString(payload));
                    if(result==null||result.version!=1||result.code!="connected")throw new InvalidDataException();
                }catch{throw new Exception("WX-06 · 助手回复格式异常。");}
            }
        }
        static void Setup() {
            Application.EnableVisualStyles();
            var form=new Form{Text="拾版 · 微信后台搜索助手",Width=490,Height=305,MaximizeBox=false,
                FormBorderStyle=FormBorderStyle.FixedDialog,StartPosition=FormStartPosition.CenterScreen};
            var intro=new Label{Left=20,Top=16,Width=440,Height=60,Text="从拾版「公众号参考库 → 微信后台搜索」复制扩展 ID。\r\n只为当前 Windows 用户安装。仅在插件请求时运行，无开机启动。\r\n请只绑定你信任的拾版扩展。"};
            var id=new TextBox{Left=20,Top=83,Width=430,MaxLength=64};
            var install=new Button{Text="安装或更新",Left=20,Top=120,Width=130,Height=32};
            var remove=new Button{Text="卸载助手",Left=310,Top=120,Width=140,Height=32};
            var check=new Button{Text="检查安装",Left=168,Top=120,Width=125,Height=32};
            var state=new Label{Left=20,Top=165,Width=435,Height=90,Text="「检查安装」只核对输入的扩展 ID、注册与文件，并测试本机通信。不会访问微信。"};
            Func<bool,System.Threading.Tasks.Task> run=async update=>{
                string current=id.Text.Trim();
                install.Enabled=check.Enabled=remove.Enabled=id.Enabled=false;
                state.Text="正在核对安装并测试本机通信…";
                try{
                    await System.Threading.Tasks.Task.Run(()=>{if(update)Install(current,false);else Verify(current);});
                    state.Text=(update?"安装完成。":"")+"本机自检通过。请回到拾版点「检测连接」，确认 Chrome 可以启动助手。";
                }catch(Exception ex){state.Text="自检未通过。"+ex.Message;}
                finally{install.Enabled=check.Enabled=remove.Enabled=id.Enabled=true;}
            };
            install.Click+=async(s,e)=>await run(true);
            check.Click+=async(s,e)=>await run(false);
            remove.Click+=(s,e)=>{try{
                if(MessageBox.Show(form,"仅卸载搜索助手，保留拾版和微信数据。继续吗？","拾版",MessageBoxButtons.OKCancel)!=DialogResult.OK)return;
                Install("",true);state.Text="已卸载。";
            }catch(Exception ex){state.Text="请退出正在运行的助手，再从原安装包重试。"+ex.Message;}};
            form.Controls.AddRange(new Control[]{intro,id,install,check,remove,state});Application.Run(form);
        }
        public class Query {public int version;public int revision;public string command;public string keyword;public string account;public string scope;public string direction;public string cursor;}
        static byte[] Bytes(Stream stream,int length){
            if(length<1||length>2048)throw new InvalidDataException();
            var bytes=new byte[length];int offset=0;
            while(offset<length){int n=stream.Read(bytes,offset,length-offset);if(n<1)throw new EndOfStreamException();offset+=n;}
            return bytes;
        }
        static void Reply(object value){
            var buffer=Utf8.GetBytes(Json.Serialize(value));
            var output=Console.OpenStandardOutput();
            output.Write(BitConverter.GetBytes(buffer.Length),0,4);
            output.Write(buffer,0,buffer.Length);output.Flush();
        }
        static bool Authorized(string origin){
            if(!Regex.IsMatch(origin??"",@"\Achrome-extension://[a-p]{32}/\z"))return false;
            if(!String.Equals(Application.ExecutablePath,Exe,StringComparison.OrdinalIgnoreCase))return false;
            var manifest=Json.Deserialize<Registration>(File.ReadAllText(Manifest,Utf8));
            return manifest.allowed_origins.Length==1&&manifest.allowed_origins[0]==origin;
        }
        public class Registration {public string name;public string path;public string type;public string[] allowed_origins;}
        static int clientRevision;
        internal static object Failure(string code,int revision){
            // Older extensions use a closed list of error codes. Send one
            // they understand if the current host has more precise detail.
            if(revision<2&&!Array.Exists(new[]{"request","closed","busy","occupied","multiple","no_submit","focus","changed","empty"},x=>x==code))
                code="unsupported";
            return new{version=1,revision=2,code=code};
        }
        static object Respond(){
            var input=Console.OpenStandardInput();
            int length=BitConverter.ToInt32(Bytes(input,4),0);
            Query q=Json.Deserialize<Query>(Utf8.GetString(Bytes(input,length)));
            if(q==null||q.version!=1)throw new Stop("request");
            clientRevision=q.revision;
            if(q.command=="ping")return new{version=1,revision=2,code="connected",history=1,searchProbe=1,passive=1,paging=1,recovery=1,direct=1};
            if(q.command=="profile_snapshot"&&q.revision==2)return Search.History(q.account,q.scope);
            if(q.command=="profile_scroll"&&q.revision==2&&q.direction!=null)
                return Search.History(q.account,q.scope,q.direction,q.cursor);
            if(q.command=="search"||q.command=="history")throw new Stop("request");
            if(q.command=="inspect")return new{version=1,revision=2,code=Search.Inspect()};
            if(q.command!="results_snapshot"||q.revision!=2||String.IsNullOrWhiteSpace(q.keyword)||q.keyword.Length>80||
                Regex.IsMatch(q.keyword,@"[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]"))throw new Stop("request");
            return Search.Run(q.keyword.Trim());
        }
        [STAThread]
        static int Main(string[] args){
            if(args.Length==0){Setup();return 0;}
            // The Chrome origin is also restricted by the native manifest.
            try{if(!Authorized(args[0]))return 2;}catch{return 2;}
            object response=null;
            var worker=new Thread(()=>{
                try{response=Respond();}
                catch(Stop e){response=Failure(e.Message,clientRevision);}
                catch{response=Failure("provider",clientRevision);}
            });
            worker.IsBackground=true;worker.SetApartmentState(ApartmentState.MTA);worker.Start();
            if(!worker.Join(14500))return 3;
            try{Reply(response);return 0;}catch{return 4;}
        }
    }
}
