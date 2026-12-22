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
    // A separate, explicit history request may open a verified public account.
    static partial class Search {
        delegate bool EnumProc(IntPtr hwnd, IntPtr data);
        [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc proc, IntPtr data);
        [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr hwnd,EnumProc proc,IntPtr data);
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
        internal static bool Dedicated(string title){
            return Is((title??"").Trim(),"搜一搜","微信搜一搜","微信搜一搜 - 微信","搜一搜 - 微信","WeChat Search","搜一搜 - WeChat","WeChat Search - WeChat");
        }
        static string Caption(IntPtr hwnd){
            var title=new StringBuilder(96);GetWindowText(hwnd,title,title.Capacity);
            return title.ToString().Trim();
        }
        internal static bool WindowMatches(string process,string cls,string title){
            return Is(process,"Weixin","WeChat","WeChatAppEx","WeixinAppEx")&&
                Is(cls,"Chrome_WidgetWin_0","Chrome_WidgetWin_1")&&
                (Is(title,"微信","WeChat")||Dedicated(title));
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
            return WindowMatches(process,cls.ToString(),Caption(hwnd));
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
        static bool Foreground(IntPtr handle){
            var front=GetForegroundWindow();
            return front==IntPtr.Zero||front==handle||GetAncestor(front,3)==handle;
        }
        static bool SearchLabel(string label){
            return Is((label??"").Trim().TrimEnd('.','…',' '),"搜一搜","微信搜一搜","搜索","搜索公众号","搜索文章","搜尋","Search","WeChat Search",
                "搜一搜公众号","搜索公众号、文章","搜索文章、公众号","搜索公众号、文章、小程序等","搜索文章、公众号、小程序等");
        }
        internal static bool CategoryRow(bool accounts,bool articles,int otherCategories,bool discovery){
            return accounts&&articles&&(otherCategories>=2||(otherCategories>=1&&discovery));
        }
        // Use UIA bounds for association only. Never send a mouse event.
        internal static bool SameRow(double[] field,double[] button){
            if(field==null||button==null||field.Length!=4||button.Length!=4||
                field[2]<=0||field[3]<=0||button[2]<=0||button[3]<=0)return false;
            double overlap=Math.Min(field[1]+field[3],button[1]+button[3])-Math.Max(field[1],button[1]);
            return overlap>=0.5*Math.Min(field[3],button[3])&&button[0]+button[2]/2>field[0]+field[2]/2&&
                button[0]-field[0]-field[2]<=Math.Max(field[2]/2,3*field[3]);
        }
        internal static bool SearchSurface(bool dedicatedWindow,bool dedicatedDoc,bool document,bool categories,
                                           string field,string hint,bool searchRole,bool pairedButton,bool strong=false){
            // The home page may expose categories as plain labels. A generic
            // WeChat title plus a generic textbox is never sufficient.
            if(!String.IsNullOrWhiteSpace(field)&&!SearchLabel(field))return false;
            bool named=SearchLabel(field)||SearchLabel(hint)||searchRole;
            if(!document)return dedicatedWindow&&named;
            if(!named)return strong&&pairedButton&&String.IsNullOrWhiteSpace(field)&&String.IsNullOrWhiteSpace(hint);
            return categories||dedicatedWindow||dedicatedDoc;
        }
        // WebView's accessible name is the entire category row on the
        // home screen, then empty on a results page. Do not match the
        // browser's omnibox (which is outside the document).
        internal static string ResultQuery(string title){
            const string suffix=" - 搜一搜";
            if(String.IsNullOrEmpty(title)||title.Length>80+suffix.Length||!title.EndsWith(suffix,StringComparison.Ordinal))return "";
            return title.Substring(0,title.Length-suffix.Length).Trim();
        }
        internal static bool SearchResource(string address){
            Uri url;
            return Uri.TryCreate(address,UriKind.Absolute,out url)&&url.Scheme=="weixin"&&
                url.Host=="resourceid"&&url.UserInfo==""&&url.IsDefaultPort&&url.AbsolutePath=="/Search/app.html";
        }
        static string DocumentAddress(IUIAutomationElement doc){
            try{
                var value=Pattern(doc,ValuePattern) as IUIAutomationValuePattern;
                if(value!=null&&!String.IsNullOrEmpty(value.CurrentValue))return value.CurrentValue;
            }catch(COMException){}
            try{
                var legacy=Pattern(doc,LegacyPattern) as IUIAutomationLegacyIAccessiblePattern;
                if(legacy!=null)return legacy.CurrentValue??"";
            }catch(COMException){}
            return "";
        }
        internal static bool EmbeddedField(string docId,string address,string title,string editId,
                                            string label,string hint,bool strong){
            if(editId!="weixin-search-input"||docId!="RootWebArea")return false;
            if(!String.IsNullOrEmpty(address)&&!SearchResource(address))return false;
            bool home=Dedicated(title),results=ResultQuery(title).Length>0;
            if(!home&&!results)return false;
            if(!SearchLabel(hint)&&!SearchLabel(label)&&!SearchResource(address)&&!strong)return false;
            if(String.IsNullOrWhiteSpace(label)||SearchLabel(label))return true;
            if(!home||!strong||label.Length>180)return false;
            // Focusing the blank field prepends two history controls to the
            // accessible name. Only allow that exact pair on the search resource.
            if(SearchResource(address))label=Regex.Replace(label.Trim(),@"^展开更多\s+清空\s+","");
            var words=Regex.Split(label.Trim(),@"\s+");
            if(words.Length<4||words.Length>20||!Is(words[0],"全部","综合"))return false;
            return Is("文章",words)&&Is("公众号",words)&&!Regex.IsMatch(label,@"聊天|消息|联系人|输入网址");
        }
        internal sealed class Panel {
            internal IntPtr handle;
            internal int pid;
            internal IUIAutomationElement doc,edit,submit;
            internal IUIAutomationValuePattern value;
            internal IUIAutomationInvokePattern invoke;
            internal bool discovery,hasCategories,embedded;
            internal string resultQuery;
            internal bool MatchesResults(string keyword){
                return !discovery&&(embedded?String.Equals(resultQuery,keyword,StringComparison.Ordinal):hasCategories);
            }
            internal bool CanSubmit(){return !Truth(value.CurrentIsReadOnly)&&invoke!=null;}
            internal string Target(){
                var key=new StringBuilder().Append(pid).Append(":").Append(handle.ToInt64());
                var sequence=edit.GetRuntimeId();
                if(sequence==null||sequence.Length==0)throw new Stop("changed");
                foreach(var n in sequence)key.Append(":").Append(n);
                return key.ToString();
            }
            internal void Guard(){
                int now;
                if(!Candidate(handle,out now)||now!=pid||Foreground(handle)||Truth(ui.AutoSetFocus))throw new Stop("busy");
            }
            internal void Check(bool verifyButton=false){
                Guard();
                var next=Identify(handle,pid);
                if(embedded!=next.embedded||resultQuery!=next.resultQuery||
                   !Truth(ui.CompareElements(doc,next.doc))||!Truth(ui.CompareElements(edit,next.edit))||
                   (verifyButton&&(!next.CanSubmit()||!Truth(ui.CompareElements(submit,next.submit)))))throw new Stop("changed");
                if(Truth(edit.CurrentHasKeyboardFocus))throw new Stop("busy");
                Guard();
            }
        }
        static IUIAutomationElement SingleVisible(IUIAutomationElementArray items,string error){
            IUIAutomationElement selected=null;
            if(items==null)return null;
            if(items.Length>32)throw new Stop(error);
            for(int i=0;i<items.Length;i++){
                var item=items.GetElement(i);
                if(Truth(item.CurrentIsOffscreen))continue;
                if(selected!=null)throw new Stop(error);
                selected=item;
            }
            return selected;
        }
        // A Chromium host can expose its page only in the raw UIA tree or on
        // a renderer child HWND. Never look for an edit box on the host window.
        internal static bool TrustedWebArea(string framework,string id,string address){
            return Is(framework,"Chrome")&&id=="RootWebArea"&&
                (SearchResource(address)||ProfileKey(address)!=""||PublicLink(address)!="");
        }
        static bool Renderer(IntPtr parent,int pid,IntPtr child){
            if(!IsWindowVisible(child)||GetAncestor(child,2)!=parent)return false;
            int owner;GetWindowThreadProcessId(child,out owner);
            if(owner!=pid)return false;
            var cls=new StringBuilder(96);GetClassName(child,cls,cls.Capacity);
            return cls.ToString()=="Chrome_RenderWidgetHostHWND";
        }
        static IUIAutomationElement WebArea(IUIAutomationElement root,ref bool hidden){
            var filter=ui.CreateOrCondition(ui.CreatePropertyCondition(Control,Document),
                ui.CreatePropertyCondition(30011,"RootWebArea"));
            var request=ui.CreateCacheRequest();
            request.TreeFilter=ui.RawViewCondition;
            request.TreeScope=(TreeScope)1;
            request.AddProperty(Control);
            var pages=root.FindAllBuildCache((TreeScope)7,filter,request);
            if(pages==null)return null;
            if(pages.Length>32)throw new Stop("documents");
            IUIAutomationElement page=null;
            for(int i=0;i<pages.Length;i++){
                var item=pages.GetElement(i);
                if(Truth(item.CurrentIsOffscreen)){hidden=true;continue;}
                if(item.CurrentControlType!=Document&&
                    !TrustedWebArea(item.CurrentFrameworkId,item.CurrentAutomationId,DocumentAddress(item)))continue;
                if(page!=null&&!Truth(ui.CompareElements(page,item)))throw new Stop("documents");
                page=item;
            }
            return page;
        }
        static IUIAutomationElement WebDocument(IntPtr hwnd,int pid,IUIAutomationElement root){
            var docs=Find(root,Document);
            var direct=SingleVisible(docs,"documents");
            if(direct!=null)return direct;
            bool hidden=docs!=null&&docs.Length!=0;
            var page=WebArea(root,ref hidden);
            if(page!=null)return page;
            var children=new List<IntPtr>();
            EnumChildWindows(hwnd,(h,d)=>{
                if(Renderer(hwnd,pid,h))children.Add(h);
                return children.Count<=8;
            },IntPtr.Zero);
            if(children.Count>8)throw new Stop("documents");
            foreach(var h in children){
                if(!Renderer(hwnd,pid,h))throw new Stop("changed");
                var child=WebArea(ui.ElementFromHandle(h),ref hidden);
                if(child==null)continue;
                // A separate renderer must prove its identity with an exact
                // internal resource or public article URL, even for Document.
                if(!TrustedWebArea(child.CurrentFrameworkId,child.CurrentAutomationId,DocumentAddress(child)))continue;
                if(page!=null&&!Truth(ui.CompareElements(page,child)))throw new Stop("documents");
                page=child;
            }
            if(page==null&&hidden)throw new Stop("document_hidden");
            return page;
        }
        static bool SearchButton(string label){
            return Is(label,"搜索","搜一搜","微信搜一搜","搜尋","Search","WeChat Search");
        }
        internal static Panel Identify(IntPtr hwnd,int pid){
            var root=ui.ElementFromHandle(hwnd);
            bool dedicatedWindow=Dedicated(Caption(hwnd));
            var doc=WebDocument(hwnd,pid,root);
            bool document=doc!=null;
            if(!document){
                // A provider may expose a standalone pane instead of a document.
                // Never search a generic WeChat window for a textbox.
                if(!dedicatedWindow)throw new Stop("document");
                doc=root;
            }
            string docTitle=document?Label(doc):"";
            bool dedicatedDoc=document&&Dedicated(docTitle);
            string query=ResultQuery(docTitle);
            bool webRoot=document&&doc.CurrentAutomationId=="RootWebArea"&&(dedicatedDoc||query.Length>0);
            if(document&&!Is(doc.CurrentFrameworkId,"Chrome")&&
                !(dedicatedWindow&&Is(doc.CurrentFrameworkId,"Win32","Qt","")))throw new Stop("framework");
            // Query exact public navigation names only. Category tabs are
            // sometimes text nodes, so do not depend on a specific tab role.
            var labels=ui.CreatePropertyCondition(30005,"公众号");
            var secondary=new[]{"全部","视频号","表情","小程序","朋友圈","視頻號","小程式","Channels","Mini Programs","Moments"};
            var navLabels=new List<string>{"公眾號","官方賬號","Official Accounts","文章","Articles","搜索","搜一搜","微信搜一搜","搜尋","Search","WeChat Search","搜索发现","搜索發現","搜尋發現"};
            navLabels.AddRange(secondary);
            foreach(var label in navLabels)
                labels=ui.CreateOrCondition(labels,ui.CreatePropertyCondition(30005,label));
            var actions=doc.FindAll(Desc,labels);
            bool accounts=false,articles=false,navAccounts=false,navArticles=false,discovery=false;
            var extras=new HashSet<string>();
            var buttons=new List<IUIAutomationElement>();
            if(actions.Length>160)throw new Stop("identity");
            for(int i=0;i<actions.Length;i++){
                var a=actions.GetElement(i);
                if(!Available(a))continue;
                int type=a.CurrentControlType;
                bool nav=type==Button||type==Tab||type==Link;
                if(type==Edit)continue;
                var name=Label(a);
                if(Is(name,"公众号","公眾號","官方賬號","Official Accounts")){accounts=true;navAccounts|=nav;}
                if(Is(name,"文章","Articles")){articles=true;navArticles|=nav;}
                if(Is(name,secondary))extras.Add(name);
                if(Is(name,"搜索发现","搜索發現","搜尋發現"))discovery=true;
                // Static captions identify the page, never a submit action.
                if(SearchButton(name)&&(type==Button||Is(a.GetCurrentPropertyValue(30101) as string,"button")))
                    buttons.Add(a);
            }
            bool strong=CategoryRow(accounts,articles,extras.Count,discovery);
            bool categories=strong||(navAccounts&&navArticles);
            if(!dedicatedWindow&&!dedicatedDoc&&!categories&&!webRoot)throw new Stop("identity");
            var edit=SingleVisible(Find(doc,Edit),"fields");
            if(edit==null)throw new Stop("field");
            if(!Available(edit))throw new Stop("field_type");
            string field=Label(edit);
            string hint=(edit.CurrentHelpText??"").Trim();
            bool role=Is(edit.GetCurrentPropertyValue(30101) as string,"searchbox");
            var fieldRect=edit.GetCurrentPropertyValue(30001) as double[];
            IUIAutomationElement submit=null;
            IUIAutomationInvokePattern invoke=null;
            foreach(var button in buttons){
                if(!SameRow(fieldRect,button.GetCurrentPropertyValue(30001) as double[]))continue;
                var candidate=Pattern(button,InvokePattern) as IUIAutomationInvokePattern;
                if(candidate==null)continue;
                if(submit!=null)throw new Stop("buttons");
                submit=button;invoke=candidate;
            }
            bool embedded=webRoot&&edit.CurrentAutomationId=="weixin-search-input";
            if(embedded){
                if(!EmbeddedField(doc.CurrentAutomationId,DocumentAddress(doc),docTitle,edit.CurrentAutomationId,field,hint,strong))
                    throw new Stop("field_type");
            }else{
                if(!dedicatedWindow&&!dedicatedDoc&&!categories)throw new Stop("identity");
                if(!SearchSurface(dedicatedWindow,dedicatedDoc,document,categories,field,hint,role,submit!=null,strong))
                    throw new Stop("field_type");
            }
            var value=Pattern(edit,ValuePattern) as IUIAutomationValuePattern;
            if(value==null)throw new Stop("value");
            return new Panel{handle=hwnd,pid=pid,doc=doc,edit=edit,value=value,discovery=discovery,
                embedded=embedded,resultQuery=query,hasCategories=accounts&&articles,submit=submit,invoke=invoke};
        }
        // Do not retry setting a value or invoking search. Only the initial
        // read-only selection may wait for the accessibility tree to appear.
        internal static Panel AwaitPage(Func<Panel> probe,Action<int> delay){
            var timer=Stopwatch.StartNew();
            int[] waits={120,240,420,650,850};
            for(int attempt=0;;attempt++){
                try{return probe();}
                catch(Stop ex){
                    if(!Is(ex.Message,"document","document_hidden","field")||attempt>=waits.Length||
                       timer.ElapsedMilliseconds+waits[attempt]>3000)throw;
                    delay(waits[attempt]);
                }
            }
        }
        static Panel Select(){
            var windows=new Dictionary<IntPtr,int>();
            EnumWindows((h,d)=>{
                int pid;
                try{if(Candidate(h,out pid))windows.Add(h,pid);}catch{}
                return true;
            },IntPtr.Zero);
            if(windows.Count==0)throw new Stop("closed");
            return AwaitPage(()=>SelectOnce(windows),Thread.Sleep);
        }
        static Panel SelectOnce(Dictionary<IntPtr,int> windows){
            Panel chosen=null;
            string failure="document";
            int best=-1;
            string[] reasons={"document","document_hidden","framework","identity","field","field_type","value","documents","fields","buttons","provider"};
            foreach(var hwnd in windows.Keys){
                int pid;
                if(!Candidate(hwnd,out pid)||pid!=windows[hwnd])throw new Stop("changed");
                Panel panel;
                try{panel=Identify(hwnd,pid);}
                catch(Stop ex){
                    int rank=(Dedicated(Caption(hwnd))?100:0)+Array.IndexOf(reasons,ex.Message);
                    if(ex.Message=="buttons"||(rank>=100&&Is(ex.Message,"documents","fields")))throw;
                    if(rank>best){failure=ex.Message;best=rank;}
                    continue;
                }
                if(chosen!=null)throw new Stop("multiple");
                chosen=panel;
            }
            if(chosen==null)throw new Stop(failure);
            chosen.Check();return chosen;
        }
        internal static string Inspect(){
            Initialize();
            var p=Select();
            if(p.embedded&&!p.discovery&&p.resultQuery.Length>0&&p.MatchesResults(p.value.CurrentValue))
                return "results_ready";
            if(Truth(p.value.CurrentIsReadOnly))throw new Stop("read_only");
            if(!p.CanSubmit())throw new Stop("no_submit");
            return p.discovery?"home_ready":"search_ready";
        }

        internal static string PublicLink(string text){
            Uri u;
            if(String.IsNullOrEmpty(text)||text.Length>65535||!Uri.TryCreate(text,UriKind.Absolute,out u)||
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
            public int revision=2;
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
                if(url=="")url=PublicLink(DocumentAddress(item));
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
            if(old!=word&&Truth(p.value.CurrentIsReadOnly))throw new Stop("read_only");
            Permission(old,word,p.CanSubmit(),own);
            bool same=word==old;
            var before=(!same&&!p.discovery&&!p.embedded)?Read(p,word):new Results();
            if(!same){
                p.Check(true);
                if(p.value.CurrentValue!=old||p.Target()!=target||!Available(p.submit))throw new Stop("changed");
                p.Guard();
                p.value.SetValue(word);
                p.Check(true);
                if(p.value.CurrentValue!=word||!Available(p.submit)||!SearchButton(Label(p.submit)))throw new Stop("changed");
                p.Guard();
                p.invoke.Invoke();
            }
            string last="";
            bool rebound=false;
            for(int retry=0;retry<12;retry++){
                Thread.Sleep(400);
                p.Guard();
                Panel current;
                // After a real submission the home document can be replaced.
                // Reacquire only for reading, only in the same window, and
                // only when the results and the unchanged query both match.
                try{current=Identify(p.handle,p.pid);}
                catch(Stop ex){
                    if(!same&&retry<6&&Is(ex.Message,"document","document_hidden","field","identity")){last="";continue;}
                    if(!same&&Is(ex.Message,"document","document_hidden"))throw new Stop("results_missing");
                    throw;
                }
                current.Guard();
                if(Truth(current.edit.CurrentHasKeyboardFocus))throw new Stop("busy");
                if(current.value.CurrentValue!=word)throw new Stop("changed");
                if(p.embedded&&!current.embedded)throw new Stop("changed");
                // A typed query alone is not a result: wait for the public
                // document title to follow it. Never collect suggestion cards.
                if(current.embedded&&!current.MatchesResults(word)){last="";continue;}
                string nextTarget=current.Target();
                if(nextTarget!=target||!Truth(ui.CompareElements(p.doc,current.doc))){
                    if(same||rebound||!current.MatchesResults(word))throw new Stop("changed");
                    rebound=true;target=nextTarget;last="";
                }
                p=current;
                if(p.discovery){last="";continue;}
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
                    output.target=(!rebound&&(!same||own))?target:null;
                    return output;
                }
                last=key;
            }
            throw new Stop("empty");
        }
    }
}
