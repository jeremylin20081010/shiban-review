using System;
using System.IO;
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
        }
        static void Setup() {
            Application.EnableVisualStyles();
            var form=new Form{Text="拾版 · 微信后台搜索助手",Width=490,Height=260,MaximizeBox=false,
                FormBorderStyle=FormBorderStyle.FixedDialog,StartPosition=FormStartPosition.CenterScreen};
            var intro=new Label{Left=20,Top=16,Width=440,Height=60,Text="从拾版「公众号参考库 → 微信后台搜索」复制扩展 ID。\r\n只为当前 Windows 用户安装。仅在插件请求时运行，无开机启动。\r\n请只绑定你信任的拾版扩展。"};
            var id=new TextBox{Left=20,Top=83,Width=430,MaxLength=64};
            var install=new Button{Text="安装或更新",Left=20,Top=120,Width=130,Height=32};
            var remove=new Button{Text="卸载助手",Left=310,Top=120,Width=140,Height=32};
            var state=new Label{Left=20,Top=165,Width=435,Height=50,Text=Folder};
            install.Click+=(s,e)=>{try{
                Install(id.Text.Trim(),false);state.Text="安装完成。请回到拾版，点「检测连接」。";
            }catch(Exception ex){state.Text="未安装。"+ex.Message;}};
            remove.Click+=(s,e)=>{try{
                if(MessageBox.Show(form,"仅卸载搜索助手，保留拾版和微信数据。继续吗？","拾版",MessageBoxButtons.OKCancel)!=DialogResult.OK)return;
                Install("",true);state.Text="已卸载。";
            }catch(Exception ex){state.Text="请退出正在运行的助手，再从原安装包重试。"+ex.Message;}};
            form.Controls.AddRange(new Control[]{intro,id,install,remove,state});Application.Run(form);
        }
        public class Query {public int version;public string command;public string keyword;public string previous;public string target;}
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
        public class Registration {public string[] allowed_origins;}
        static object Respond(){
            var input=Console.OpenStandardInput();
            int length=BitConverter.ToInt32(Bytes(input,4),0);
            Query q=Json.Deserialize<Query>(Utf8.GetString(Bytes(input,length)));
            if(q==null||q.version!=1)throw new Stop("request");
            if(q.command=="ping")return new{version=1,code="connected"};
            if(q.command!="search"||String.IsNullOrWhiteSpace(q.keyword)||q.keyword.Length>80||
                Regex.IsMatch(q.keyword,@"[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]"))throw new Stop("request");
            return Search.Run(q.keyword.Trim(),q.previous,q.target);
        }
        [STAThread]
        static int Main(string[] args){
            if(args.Length==0){Setup();return 0;}
            // The Chrome origin is also restricted by the native manifest.
            try{if(!Authorized(args[0]))return 2;}catch{return 2;}
            object response=null;
            var worker=new Thread(()=>{
                try{response=Respond();}
                catch(Stop e){response=new{version=1,code=e.Message};}
                catch{response=new{version=1,code="unsupported"};}
            });
            worker.IsBackground=true;worker.SetApartmentState(ApartmentState.MTA);worker.Start();
            if(!worker.Join(14500))return 3;
            try{Reply(response);return 0;}catch{return 4;}
        }
    }
}
