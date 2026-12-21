using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using ShibanUIA;

namespace Shiban {
    sealed class Stop:Exception { public Stop(string code):base(code){} }

    // Only operate on an already open, inactive, public search document.
    // Never open the client, click a result, switch tabs or send input events.
    static class Search {
        delegate bool EnumProc(IntPtr hwnd, IntPtr data);
        [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc proc, IntPtr data);
        [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr hwnd,uint flags);
        [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
        [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hwnd);
        [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd,out int pid);
        [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr hwnd,StringBuilder text,int capacity);
        [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr hwnd,StringBuilder text,int capacity);
        const int Control=30003,Edit=50004,Document=50030,Button=50000,Link=50005,Tab=50019;
        const int ValuePattern=10002,InvokePattern=10000,LegacyPattern=10018;
        static readonly TreeScope Desc=(TreeScope)4;
        static IUIAutomation2 ui;
        static bool Truth(object value){return Convert.ToBoolean(value);}
        internal static void Initialize(){
            var cls=Type.GetTypeFromCLSID(new Guid("E22AD333-B25F-460C-83D0-0581107395C9"));
            ui=(IUIAutomation2)Activator.CreateInstance(cls);
            ui.AutoSetFocus=0;
            ui.ConnectionTimeout=1500;ui.TransactionTimeout=2200;
            if(Truth(ui.AutoSetFocus))throw new Stop("focus");
        }
        static bool Is(string value,params string[] options){
            foreach(string o in options)if(String.Equals(o,value,StringComparison.OrdinalIgnoreCase))return true;
            return false;
        }
        internal static bool WindowMatches(string process,string cls,string title){
            return Is(process,"Weixin","WeChat","WeChatAppEx","WeixinAppEx")&&
                Is(cls,"Chrome_WidgetWin_0","Chrome_WidgetWin_1")&&
                Is(title,"微信","WeChat","搜一搜","微信搜一搜","微信搜一搜 - 微信","搜一搜 - 微信","WeChat Search");
        }
        static bool Candidate(IntPtr hwnd,out int pid){
            pid=0;
            if(!IsWindowVisible(hwnd)||IsIconic(hwnd))return false;
            var cls=new StringBuilder(96);
            GetClassName(hwnd,cls,cls.Capacity);
            if(!Is(cls.ToString(),"Chrome_WidgetWin_0","Chrome_WidgetWin_1"))return false;
            GetWindowThreadProcessId(hwnd,out pid);
            string process;
            using(var p=Process.GetProcessById(pid)){process=p.ProcessName;}
            if(!Is(process,"Weixin","WeChat","WeChatAppEx","WeixinAppEx"))return false;
            var title=new StringBuilder(96);GetWindowText(hwnd,title,title.Capacity);
            return WindowMatches(process,cls.ToString(),title.ToString());
        }
        static IUIAutomationElementArray Find(IUIAutomationElement parent,params int[] types){
            var cond=ui.CreatePropertyCondition(Control,types[0]);
            for(int i=1;i<types.Length;i++)cond=ui.CreateOrCondition(cond,ui.CreatePropertyCondition(Control,types[i]));
            return parent.FindAll(Desc,cond);
        }
        static string Label(IUIAutomationElement e){return (e.CurrentName??"").Trim();}
        static bool Available(IUIAutomationElement e){
            return Truth(e.CurrentIsEnabled)&&!Truth(e.CurrentIsOffscreen)&&!Truth(e.CurrentIsPassword);
        }
        static object Pattern(IUIAutomationElement e,int id){
            try{return e.GetCurrentPattern(id);}catch(COMException){return null;}
        }
        sealed class Panel {
            internal IntPtr handle;
            internal int pid;
            internal IUIAutomationElement doc,edit,submit;
            internal IUIAutomationValuePattern value;
            internal IUIAutomationInvokePattern invoke;
            internal string Target(){
                var key=new StringBuilder().Append(pid).Append(":").Append(handle.ToInt64());
                foreach(var n in edit.GetRuntimeId())key.Append(":").Append(n);
                return key.ToString();
            }
            internal void Check(){
                int now;
                if(!Candidate(handle,out now)||now!=pid||GetForegroundWindow()==handle||
                    GetAncestor(GetForegroundWindow(),3)==handle||
                    Truth(ui.AutoSetFocus)||!Available(edit)||Truth(edit.CurrentHasKeyboardFocus))throw new Stop("busy");
                var root=ui.ElementFromHandle(handle);
                var docs=Find(root,Document);
                if(docs.Length!=1||!Truth(ui.CompareElements(doc,docs.GetElement(0))))throw new Stop("changed");
                var fields=Find(doc,Edit);
                if(fields.Length!=1||!Truth(ui.CompareElements(edit,fields.GetElement(0))))throw new Stop("changed");
            }
        }
        static Panel Identify(IntPtr hwnd,int pid){
            var root=ui.ElementFromHandle(hwnd);
            var docs=Find(root,Document);
            if(docs.Length!=1)return null;
            var doc=docs.GetElement(0);
            if(!Is(doc.CurrentFrameworkId,"Chrome"))return null;
            // Require search-specific navigation markers, not just a generic
            // Chrome window title or a single textbox in a web view.
            // Check only exact public navigation labels before considering a
            // document. Do not iterate arbitrary button captions in other panes.
            var labels=ui.CreatePropertyCondition(30005,"公众号");
            foreach(var label in new[]{"公眾號","官方賬號","Official Accounts","文章","Articles","搜索","搜一搜","搜尋","Search"})
                labels=ui.CreateOrCondition(labels,ui.CreatePropertyCondition(30005,label));
            var actions=doc.FindAll(Desc,labels);
            bool accounts=false,articles=false;
            IUIAutomationElement submit=null;
            int submits=0;
            for(int i=0;i<Math.Min(150,actions.Length);i++){
                var a=actions.GetElement(i);
                if(!Available(a)||(a.CurrentControlType!=Button&&a.CurrentControlType!=Tab&&a.CurrentControlType!=Link))continue;
                var name=Label(a);
                if(Is(name,"公众号","公眾號","官方賬號","Official Accounts"))accounts=true;
                if(Is(name,"文章","Articles"))articles=true;
                if(a.CurrentControlType==Button&&Is(name,"搜索","搜一搜","搜尋","Search")){
                    submit=a;submits++;
                }
            }
            if(!accounts||!articles)return null;
            var fields=Find(doc,Edit);
            if(fields.Length!=1)return null;
            var edit=fields.GetElement(0);
            if(!Available(edit)||!Is(Label(edit),"","搜一搜","搜索","搜索公众号","搜索文章","搜尋","Search","WeChat Search"))return null;
            var value=Pattern(edit,ValuePattern) as IUIAutomationValuePattern;
            if(value==null||Truth(value.CurrentIsReadOnly))return null;
            return new Panel{handle=hwnd,pid=pid,doc=doc,edit=edit,value=value,
                submit=submits==1?submit:null,invoke=submits==1?Pattern(submit,InvokePattern) as IUIAutomationInvokePattern:null};
        }
        static Panel Select(){
            var windows=new List<IntPtr>();
            EnumWindows((h,d)=>{
                int pid;
                try{if(Candidate(h,out pid))windows.Add(h);}catch{}
                return true;
            },IntPtr.Zero);
            if(windows.Count==0)throw new Stop("closed");
            Panel chosen=null;
            foreach(var hwnd in windows){
                int pid;
                if(!Candidate(hwnd,out pid))continue;
                var panel=Identify(hwnd,pid);
                if(panel==null)continue;
                if(chosen!=null)throw new Stop("multiple");
                chosen=panel;
            }
            if(chosen==null)throw new Stop("unsupported");
            chosen.Check();return chosen;
        }

        internal static string PublicLink(string text){
            Uri u;
            if(String.IsNullOrEmpty(text)||text.Length>4096||!Uri.TryCreate(text,UriKind.Absolute,out u)||
                !Is(u.Scheme,"https","http")||u.Host!="mp.weixin.qq.com"||!u.IsDefaultPort||u.UserInfo!="")return "";
            const string prefix="https://mp.weixin.qq.com";
            if(Regex.IsMatch(u.AbsolutePath,@"^/s/[A-Za-z0-9_-]{5,128}$"))return prefix+u.AbsolutePath;
            if(u.AbsolutePath!="/s")return "";
            var clean=new List<string>();
            foreach(string key in new[]{"__biz","mid","idx","sn"}){
                var m=Regex.Match(u.Query,@"[?&]"+key+@"=([^&]+)");
                if(!m.Success)return "";
                string decoded=Uri.UnescapeDataString(m.Groups[1].Value);
                if(!Regex.IsMatch(decoded,Is(key,"mid","idx")?@"^[0-9]{1,32}$":@"^[a-zA-Z0-9_+=/-]{1,256}$"))return "";
                clean.Add(key+"="+Uri.EscapeDataString(decoded));
            }
            return prefix+"/s?"+String.Join("&",clean);
        }
        internal static string Account(string name,string word){
            if(String.IsNullOrEmpty(name)||name.Length>320)return "";
            var m=Regex.Match(name,@"^(?:公众号[：:\s]+(?<name>[^,\r\n，]{1,64})|(?<name>[^,\r\n，]{1,64}?)[\s,，]+(?:公众号(?:\s|$)|微信号[：:]))");
            string result=m.Groups["name"].Value.Trim();
            if(result.IndexOf(word,StringComparison.OrdinalIgnoreCase)<0||Regex.IsMatch(result,@"[<>\p{C}]"))return "";
            return result;
        }
        internal sealed class Results {
            public int version=1;
            public string code="ok";
            public string target;
            public List<string> titles=new List<string>();
            public List<string> links=new List<string>();
            public List<string> accounts=new List<string>();
            internal string Signature(){return String.Join("|",links)+"\n"+String.Join("|",accounts);}
        }
        static Results Read(Panel p,string word){
            var list=Find(p.doc,Link,Button);
            var output=new Results();
            for(int i=0;i<Math.Min(180,list.Length);i++){
                var item=list.GetElement(i);
                if(Truth(item.CurrentIsPassword))continue;
                string name=Label(item);
                if(name.Length==0)continue;
                var account=Account(name,word);
                if(account!=""&&output.accounts.Count<40&&!output.accounts.Contains(account))output.accounts.Add(account);
                string url=PublicLink(name);
                if(url==""){
                    var value=Pattern(item,ValuePattern) as IUIAutomationValuePattern;
                    if(value!=null)url=PublicLink(value.CurrentValue);
                }
                if(url==""){
                    var legacy=Pattern(item,LegacyPattern) as IUIAutomationLegacyIAccessiblePattern;
                    if(legacy!=null)url=PublicLink(legacy.CurrentValue);
                }
                if(url!=""&&output.links.Count<60&&!output.links.Contains(url)){
                    output.links.Add(url);
                    string title=name.Length<=120&&!Regex.IsMatch(name,@"[\p{C}<>]|https?://",RegexOptions.IgnoreCase)?name:"";
                    output.titles.Add(title);
                }
            }
            return output;
        }
        internal static void Permission(string current,string keyword,bool canSubmit,bool own=false){
            if(current==keyword)return;
            if(!String.IsNullOrEmpty(current)&&!own)throw new Stop("occupied");
            if(!canSubmit)throw new Stop("no_submit");
        }
        internal static Results Run(string word,string previous,string previousTarget){
            Initialize();
            var p=Select();
            string old=p.value.CurrentValue;
            string target=p.Target();
            bool own=target==previousTarget&&old==previous;
            Permission(old,word,p.invoke!=null,own);
            bool same=word==old;
            var before=Read(p,word);
            if(!same){
                p.Check();
                if(p.value.CurrentValue!=old||p.Target()!=target||!Available(p.submit))throw new Stop("changed");
                p.value.SetValue(word);
                p.Check();
                if(p.value.CurrentValue!=word||!Available(p.submit)||!Is(Label(p.submit),"搜索","搜一搜","搜尋","Search"))
                    throw new Stop("changed");
                p.invoke.Invoke();
            }
            string last="";
            for(int retry=0;retry<12;retry++){
                Thread.Sleep(400);
                p.Check();
                if(p.value.CurrentValue!=word)throw new Stop("changed");
                var output=Read(p,word);
                if(!same){
                    for(int i=output.links.Count-1;i>=0;i--)if(before.links.Contains(output.links[i])){
                        output.links.RemoveAt(i);output.titles.RemoveAt(i);
                    }
                    output.accounts.RemoveAll(x=>before.accounts.Contains(x));
                }
                if(output.links.Count+output.accounts.Count==0){last="";continue;}
                string key=output.Signature();
                if(last==key){
                    p.Check();
                    if(p.value.CurrentValue!=word||p.Target()!=target)throw new Stop("changed");
                    // A pre-existing search that only got read is never ours.
                    output.target=(!same||own)?target:null;
                    return output;
                }
                last=key;
            }
            throw new Stop("empty");
        }
    }
}
