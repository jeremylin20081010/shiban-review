using System;
using System.Collections.Generic;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Text.RegularExpressions;
using ShibanUIA;

namespace Shiban {
    static partial class Search {
        // Only a bound, inactive public profile and its own articles are
        // eligible. No general-purpose click, URL, keyboard or clipboard API.
        const int TextType=50020;
        static string HashId(string s){
            using(var h=SHA256.Create())return BitConverter.ToString(h.ComputeHash(Encoding.UTF8.GetBytes(s))).Replace("-","");
        }
        static string Compact(string text){return Regex.Replace(text??"", @"[\s\u200b\ufeff]+","");}
        internal static string ProfileKey(string raw){
            Uri u;
            if(!Uri.TryCreate(raw,UriKind.Absolute,out u)||u.Scheme!="weixin"||u.Host!="resourceid"||
                u.UserInfo!=""||!u.IsDefaultPort||u.AbsolutePath!="/SubscriptionProfile/profile.html")return "";
            var ids=Regex.Matches(u.Query,@"[?&]userName=([^&]+)");
            if(ids.Count!=1)return "";
            var id=Uri.UnescapeDataString(ids[0].Groups[1].Value);
            if(!Regex.IsMatch(id,@"\A[a-zA-Z0-9_.@-]{2,128}\z"))return "";
            return HashId(id);
        }
        internal static string CardDate(string label,DateTime today){
            string t=Compact(label);
            DateTime date;
            if(t=="今天"||t=="今日")date=today;
            else if(t=="昨天"||t=="昨日")date=today.AddDays(-1);
            else if(t=="前天")date=today.AddDays(-2);
            else if(Regex.IsMatch(t,@"^(?:星期|周)[日天一二三四五六]$")){
                int week="日一二三四五六".IndexOf(t[t.Length-1]);
                int delta=((int)today.DayOfWeek-Math.Max(0,week)+7)%7;
                date=today.AddDays(delta==0?-7:-delta);
            }else{
                var m=Regex.Match(t,@"^(?:(\d{4})[年/-])?(\d{1,2})[月/-](\d{1,2})日?(?:\d{1,2}:\d\d)?$");
                if(!m.Success)return "";
                int year=m.Groups[1].Success?Int32.Parse(m.Groups[1].Value):today.Year;
                int month=Int32.Parse(m.Groups[2].Value),day=Int32.Parse(m.Groups[3].Value);
                if(!m.Groups[1].Success&&(month>today.Month||month==today.Month&&day>today.Day))year--;
                if(year<2012||year>today.Year||month<1||month>12||day<1||day>DateTime.DaysInMonth(year,month))return "";
                date=new DateTime(year,month,day);
            }
            return date.ToString("yyyy-MM-dd",CultureInfo.InvariantCulture);
        }
        internal static string CardTitle(string name){
            if(String.IsNullOrEmpty(name)||name.Length>1024)return "";
            var m=Regex.Match(name,@"^(.{1,512}?)\s+阅读(?:量)?\s*[:：]?\s*(?:\d|万)",RegexOptions.Singleline);
            if(!m.Success)return "";
            var title=Regex.Replace(m.Groups[1].Value,@"\s+"," ").Trim();
            if(title.Length==0||Regex.IsMatch(title,@"^(?:关注|取消关注|私信|已关注|更多操作|展开合集|发消息|查看头像)$"))return "";
            return title;
        }
        internal sealed class Entry {
            public string title,date,key,url;
            internal IUIAutomationElement control;
            internal bool duplicate;
        }
        sealed class Profile {
            internal Panel window;
            internal string scope,account;
            internal List<Entry> cards=new List<Entry>();
            internal int ambiguous,unparsed;
            internal bool end;
            internal string Cursor(){
                var state=new StringBuilder(scope);
                foreach(var entry in cards)state.Append('|').Append(entry.key).Append(entry.duplicate?"!":"");
                return HashId(state.ToString());
            }
            internal void Check(){
                window.Guard();
                var now=CurrentDoc(window);
                if(!Truth(ui.CompareElements(now,window.doc))||Scope(window,now)!=scope||Label(now)!=account)throw new Stop("history_changed");
                window.Guard();
            }
            internal object Page(bool moved=false,string stall="",bool seekingTop=false){
                var safe=cards.FindAll(c=>!c.duplicate);
                if(safe.Count==0&&!end)throw new Stop("history_cards");
                // A virtual list may already be at the last screen when the
                // user starts another date range. Its visible tail alone
                // does not establish that the newer articles were scanned.
                bool needTop=false;
                if(end&&window!=null&&cards.Count>0){
                    var list=ListScroll(window.doc,cards);
                    needTop=list!=null&&list.CurrentVerticalScrollPercent>0.01;
                    Check();
                }
                return new{version=1,revision=2,code="history_page",scope=scope,account=account,cards=safe,needTop=needTop,
                    skipped=ambiguous+unparsed,end=end,paging=1,cursor=Cursor(),moved=moved,stall=stall,seekingTop=seekingTop};
            }
        }
        static IUIAutomationElement CurrentDoc(Panel p){
            p.Guard();
            IUIAutomationElement doc;
            try{doc=WebDocument(p.handle,p.pid,ui.ElementFromHandle(p.handle));}
            catch(Stop ex){
                if(ex.Message=="document_hidden")throw new Stop("history_page_missing");
                throw;
            }
            if(doc==null||!Is(doc.CurrentFrameworkId,"Chrome")||doc.CurrentAutomationId!="RootWebArea")
                throw new Stop("history_page_missing");
            return doc;
        }
        static string Scope(Panel p,IUIAutomationElement doc){
            var marker=ProfileKey(DocumentAddress(doc));
            return marker==""?"":HashId(p.pid+"|"+p.handle.ToInt64()+"|"+marker);
        }
        static Profile Bound(Panel p,string account,string scope){
            var doc=CurrentDoc(p);
            var token=Scope(p,doc);
            if(token=="")throw new Stop("history_page_missing");
            string name=Label(doc);
            if(name.Length==0||name.Length>128||Regex.IsMatch(name,@"[\p{C}<>]")||
                (!String.IsNullOrEmpty(account)&&name!=account)||(!String.IsNullOrEmpty(scope)&&token!=scope))
                throw new Stop("history_changed");
            p.doc=doc;
            return new Profile{window=p,account=name,scope=token};
        }
        static Profile Scan(Profile a){
            a.Check();
            ReadCards(a,Find(a.window.doc,TextType,Button,Tab,Link),DateTime.UtcNow.AddHours(8).Date);
            a.Check();return a;
        }
        static void ReadCards(Profile a,IUIAutomationElementArray fields,DateTime today){
            if(fields.Length>3600)throw new Stop("history_limit");
            bool section=false;
            string date="";
            var seen=new Dictionary<string,Entry>();
            for(int i=0;i<fields.Length;i++){
                var e=fields.GetElement(i);
                int type=e.CurrentControlType;
                string name=Label(e);
                if(type==Tab&&name=="文章"){section=true;continue;}
                if(!section)continue;
                if(type==TextType){
                    if(Is(name,"没有更多了","已无更多","没有更多消息","暂无更多内容","已显示全部内容"))a.end=true;
                    string parsed=CardDate(name,today);
                    if(parsed!="")date=parsed;
                    else if(name=="置顶"||Regex.IsMatch(name,@"^(?:\d{4}年)?\d{1,2}月\d{1,2}日$"))date="";
                    continue;
                }
                if(type!=Button&&type!=Link)continue;
                string title=CardTitle(name);
                if(title==""){
                    if(Regex.IsMatch(name,@"\d+个内容|阅读|篇文章"))a.unparsed++;
                    continue;
                }
                if(date==""){a.unparsed++;continue;}
                string key=HashId(date+"|"+Compact(title));
                if(seen.ContainsKey(key)){
                    if(!seen[key].duplicate)a.ambiguous++;
                    seen[key].duplicate=true;a.ambiguous++;continue;
                }
                var item=new Entry{date=date,title=title,key=key,control=e,url=CardAddress(e)};
                seen.Add(key,item);a.cards.Add(item);
            }
            if(!section)throw new Stop("history_cards");
        }
        // Only read addresses exposed on the card or a single unambiguous
        // descendant. Never invoke a card, tab, link, or byline.
        static string ExposedAddress(IUIAutomationElement e){
            string link=PublicLink(DocumentAddress(e));
            if(link!="")return link;
            // Some cards expose an address only as a tooltip. Accept only
            // an entire public URL, never arbitrary text or page parameters.
            try{return PublicLink(e.CurrentHelpText);}
            catch(COMException){return "";}
        }
        static string CardAddress(IUIAutomationElement e){
            string link=ExposedAddress(e);
            if(link!="")return link;
            var children=Find(e,Link);
            if(children==null||children.Length>8)return "";
            for(int i=0;i<children.Length;i++){
                var next=ExposedAddress(children.GetElement(i));
                if(next=="")continue;
                if(link!=""&&next!=link)return "";
                link=next;
            }
            return link;
        }
        static IUIAutomationElement ById(IUIAutomationElement doc,string id){
            return doc.FindFirst(Desc,ui.CreatePropertyCondition(30011,id));
        }
        static object ReadOpenArticle(Panel p,IUIAutomationElement doc,string url,string expected){
            var title=ById(doc,"activity-name");
            var byline=ById(doc,"js_name");
            if(title==null||byline==null)return null;
            var name=Label(byline);
            var headline=Regex.Replace(Label(title),@"\s+"," ").Trim();
            if(name.Length==0||name.Length>128||headline.Length==0||headline.Length>512||
                !String.IsNullOrEmpty(expected)&&name!=expected)return null;
            p.Guard();
            var current=CurrentDoc(p);
            if(!Truth(ui.CompareElements(doc,current))||PublicLink(DocumentAddress(current))!=url||
                Label(byline)!=name)throw new Stop("history_changed");
            return new{version=1,revision=2,code="history_open",account=name,title=headline,url=url};
        }
        // The only mutating operation available to the host is changing
        // the vertical scroll position of an already verified profile list.
        // Find a shared ancestor of the cards, stopping at the web document.
        static IUIAutomationScrollPattern ListScroll(IUIAutomationElement doc,List<Entry> rows){
            if(rows.Count==0)return null;
            var ancestors=new List<IUIAutomationElement>();
            var walker=ui.RawViewWalker;
            var node=rows[0].control;
            bool inside=false;
            for(int i=0;i<32&&node!=null;i++){
                ancestors.Add(node);
                if(Truth(ui.CompareElements(node,doc))){inside=true;break;}
                node=walker.GetParentElement(node);
            }
            if(!inside)return null;
            node=rows[rows.Count-1].control;
            for(int i=0;i<32&&node!=null;i++){
                foreach(var ancestor in ancestors){
                    if(!Truth(ui.CompareElements(node,ancestor)))continue;
                    var scroll=Pattern(node,10004) as IUIAutomationScrollPattern;
                    if(scroll!=null&&Truth(scroll.CurrentVerticallyScrollable))return scroll;
                    break;
                }
                if(Truth(ui.CompareElements(node,doc)))break;
                node=walker.GetParentElement(node);
            }
            return null;
        }
        internal static double NextScroll(double current,double view,bool top){
            if(!(current>=0&&current<=100))throw new Stop("history_scroll");
            if(top)return 0;
            if(!(view>0&&view<100))throw new Stop("history_scroll");
            // Keep overlap even for virtualized lists.
            return Math.Min(100,current+80*view/(100-view));
        }
        static void MoveList(IUIAutomationScrollPattern list,double target,Action verify){
            if(list==null||!(target>=0&&target<=100)||Truth(ui.AutoSetFocus))throw new Stop("history_scroll");
            verify();
            list.SetScrollPercent(-1,target);
            verify();
        }
        // Some Chromium providers accept an absolute position without moving.
        // Ask only the same list to move a page. No simulated key or pointer.
        static void RelativePage(IUIAutomationScrollPattern list,bool up,Action verify){
            if(list==null||Truth(ui.AutoSetFocus))throw new Stop("history_scroll");
            // UIA ScrollAmount: 2 NoAmount, 0 LargeDecrement, 3 LargeIncrement.
            verify();
            list.Scroll((ScrollAmount)2,(ScrollAmount)(up?0:3));
            verify();
        }
        internal static double RearmPosition(double view){
            if(!(view>0&&view<100))throw new Stop("history_scroll");
            return Math.Max(0,100-Math.Min(35,40*view/(100-view)));
        }
        static object PageStep(Profile page,string cursor,string direction){
            page.Check();
            bool top=direction=="top";
            // A page may have appended rows between commands. Return those
            // first, without acting on a stale cursor.
            if(page.Cursor()!=cursor||(!top&&page.end))return page.Page();
            var list=ListScroll(page.window.doc,page.cards);
            if(list==null)throw new Stop("history_scroll");
            return AdvanceList(list,cursor,top,page.Check,()=>Scan(Bound(page.window,page.account,page.scope)));
        }
        static object AdvanceList(IUIAutomationScrollPattern list,string cursor,bool top,Action verify,Func<Profile> capture){
            verify();
            double before=list.CurrentVerticalScrollPercent;
            double view=list.CurrentVerticalViewSize;
            double target=NextScroll(before,view,top);
            if(top&&before<0.1)return capture().Page();
            bool relative=false;
            // A second command at 100% used to do nothing. Back away a
            // fraction of the viewport, then re-enter the lazy-load zone.
            if(!top&&before>=99.99){
                target=100;
                try{MoveList(list,RearmPosition(view),verify);}
                catch(COMException){verify();}
                Thread.Sleep(350);
                verify();
                var checkpoint=capture();
                if(checkpoint.end)return checkpoint.Page();
                // A late append may have arrived while re-arming. Do not
                // scroll past it. A transient virtualized slice is also kept.
                if(checkpoint.Cursor()!=cursor)return checkpoint.Page(true);
            }
            try{MoveList(list,target,verify);}
            catch(COMException){
                verify();
                try{RelativePage(list,top,verify);relative=true;}
                catch(COMException){throw new Stop("history_scroll");}
            }
            Profile fresh=null;
            double now=before;
            var elapsed=System.Diagnostics.Stopwatch.StartNew();
            for(int i=0;i<7;i++){
                Thread.Sleep(i==0?280:400);
                verify();
                fresh=capture();
                bool changed=fresh.Cursor()!=cursor;
                try{now=list.CurrentVerticalScrollPercent;}
                catch(COMException){
                    if(changed)return fresh.Page(true,"",top);
                    throw new Stop("history_scroll");
                }
                if(!(now>=0&&now<=100))throw new Stop("history_scroll");
                if(top&&now<0.1)return fresh.Page(true);
                if(!top&&(changed||fresh.end))return fresh.Page(true);
                if(!top&&now>before+0.00001&&now<99.99)return fresh.Page(true);
                if(top&&(changed||now<before-0.00001))return fresh.Page(true,"",true);
                if(elapsed.ElapsedMilliseconds>=6500)break;
                if(!relative&&i==1&&(top||now<99.99)){
                    // Rebind in case the original scroll provider was replaced.
                    if(fresh.window!=null)list=ListScroll(fresh.window.doc,fresh.cards);
                    try{RelativePage(list,top,verify);}
                    catch(COMException){throw new Stop("history_scroll");}
                    relative=true;
                }
            }
            // Preserve rows including addresses revealed after the first
            // scan, and let Chrome recheck asynchronously outside this host.
            return fresh.Page(false,top?"top":now>=99.99?"bottom":"stationary");
        }
        internal static object History(string account,string scope,string direction=null,string cursor=null){
            if((account??"").Length>128||(!String.IsNullOrEmpty(scope)&&
                !Regex.IsMatch(scope,@"\A[A-F0-9]{64}\z")))throw new Stop("request");
            bool advance=direction!=null;
            if(advance&&(!Is(direction,"top","older")||String.IsNullOrEmpty(account)||
                String.IsNullOrEmpty(scope)||!Regex.IsMatch(cursor??"", @"\A[A-F0-9]{64}\z")))throw new Stop("request");
            Initialize();
            var windows=new List<IntPtr>();
            EnumWindows((h,d)=>{int pid;try{if(Candidate(h,out pid))windows.Add(h);}catch{}return true;},IntPtr.Zero);
            object found=null;
            Profile bound=null;
            foreach(var h in windows){
                int pid;
                if(!Candidate(h,out pid)||Foreground(h))continue;
                var p=new Panel{handle=h,pid=pid};
                object page=null;
                try{
                    var doc=CurrentDoc(p);
                    var address=DocumentAddress(doc);
                    if(ProfileKey(address)!=""){
                        var profile=Bound(p,account,scope);
                        var snapshot=Scan(profile);
                        page=snapshot.Page();
                        bound=snapshot;
                    }else if(String.IsNullOrEmpty(scope)){
                        var url=PublicLink(address);
                        if(url!="")page=ReadOpenArticle(p,doc,url,account);
                    }
                }catch(Stop ex){
                    if(ex.Message=="history_page_missing"||ex.Message=="history_changed")continue;
                    throw;
                }
                if(page==null)continue;
                if(found!=null)throw new Stop("multiple");
                found=page;
            }
            if(found==null)throw new Stop(String.IsNullOrEmpty(scope)?"history_page_missing":"history_changed");
            if(advance){
                if(bound==null)throw new Stop("history_changed");
                return PageStep(bound,cursor,direction);
            }
            return found;
        }
    }
}
