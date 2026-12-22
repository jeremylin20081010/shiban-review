using System;
using System.Collections.Generic;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using ShibanUIA;

namespace Shiban {
    static partial class Search {
        // Only a bound, inactive public profile and its own articles are
        // eligible. No general-purpose click, URL, keyboard or clipboard API.
        const int TextType=50020,ScrollPattern=10004,ScrollItemPattern=10017;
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
            public string title,date,key;
            internal IUIAutomationElement control;
            internal bool duplicate;
        }
        sealed class Profile {
            internal Panel window;
            internal string scope,account;
            internal List<Entry> cards=new List<Entry>();
            internal int ambiguous,unparsed;
            internal bool end;
            internal void Check(){
                window.Guard();
                var now=CurrentDoc(window);
                if(!Truth(ui.CompareElements(now,window.doc))||Scope(window,now)!=scope||Label(now)!=account)throw new Stop("history_changed");
                window.Guard();
            }
            internal object Page(){
                var safe=cards.FindAll(c=>!c.duplicate);
                if(safe.Count==0&&!end)throw new Stop("history_cards");
                return new{version=1,revision=2,code="history_page",scope=scope,account=account,cards=safe,
                    skipped=ambiguous+unparsed,end=end};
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
        static void InvokePublic(Panel p,IUIAutomationElement button,string label){
            if(button==null||button.CurrentControlType!=Button||Label(button)!=label||
               !Truth(button.CurrentIsEnabled)||Truth(button.CurrentIsPassword))throw new Stop("history_changed");
            var action=Pattern(button,InvokePattern) as IUIAutomationInvokePattern;
            if(action==null)throw new Stop("history_invoke");
            p.Guard();
            if(!Truth(ui.CompareElements(p.doc,CurrentDoc(p))))throw new Stop("history_changed");
            p.Guard();
            action.Invoke();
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
        static Profile Locate(string account,string scope,bool allowSearch){
            var all=new List<IntPtr>();
            EnumWindows((h,d)=>{int pid;try{if(Candidate(h,out pid))all.Add(h);}catch{}return true;},IntPtr.Zero);
            Profile found=null;
            foreach(var h in all){
                int pid;
                if(!Candidate(h,out pid)||Foreground(h))continue;
                var p=new Panel{handle=h,pid=pid};
                Profile match;
                try{match=Bound(p,account,scope);}
                catch(Stop ex){if(ex.Message=="history_page_missing"||ex.Message=="history_changed")continue;throw;}
                if(found!=null)throw new Stop("multiple");
                found=match;
            }
            if(found!=null)return found;
            if(!allowSearch||String.IsNullOrEmpty(account))throw new Stop("history_page_missing");
            var search=Select();
            if(!search.embedded||!search.MatchesResults(search.value.CurrentValue))throw new Stop("history_account");
            var buttons=Find(search.doc,Button);
            IUIAutomationElement hit=null;
            string title="";
            for(int i=0;i<Math.Min(buttons.Length,200);i++){
                var b=buttons.GetElement(i);
                var label=Label(b);
                if(Account(label,search.resultQuery)!=account||!Regex.IsMatch(label,@"\s公众号\s+账号描述[:：]"))continue;
                if(hit!=null)throw new Stop("multiple");
                hit=b;title=label;
            }
            if(hit==null)throw new Stop("history_account");
            search.Check();
            if(!search.MatchesResults(search.value.CurrentValue))throw new Stop("changed");
            InvokePublic(search,hit,title);
            return WaitProfile(search,account,"");
        }
        static Profile WaitProfile(Panel p,string account,string scope){
            for(int i=0;i<20;i++){
                Thread.Sleep(220);p.Guard();
                try{
                    var a=Bound(p,account,scope);
                    if(Find(a.window.doc,Tab).Length>0)return a;
                }catch(Stop ex){if(ex.Message!="history_page_missing")throw;}
                catch(COMException){}
            }
            throw new Stop("history_return");
        }
        static Profile Scan(Profile a){
            a.Check();
            ReadCards(a,Find(a.window.doc,TextType,Button,Tab),DateTime.UtcNow.AddHours(8).Date);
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
                if(type!=Button)continue;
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
                var item=new Entry{date=date,title=title,key=key,control=e};
                seen.Add(key,item);a.cards.Add(item);
            }
            if(!section)throw new Stop("history_cards");
        }
        // Loading older cards is strictly scoped to a verified profile.
        // Where the provider lacks these patterns, let the user scroll.
        static void Reveal(Profile a,IUIAutomationElement target,bool bottom){
            a.Check();
            var into=Pattern(target,ScrollItemPattern) as IUIAutomationScrollItemPattern;
            if(into!=null){
                a.window.Guard();into.ScrollIntoView();
                Thread.Sleep(260);a.Check();
                if(!bottom)return;
            }
            var node=target;
            for(int level=0;level<16&&node!=null;level++){
                var scroll=Pattern(node,ScrollPattern) as IUIAutomationScrollPattern;
                if(scroll!=null&&Truth(scroll.CurrentVerticallyScrollable)){
                    a.Check();
                    if(bottom)scroll.SetScrollPercent(-1,100);
                    else{
                        // The exact card is already bound. An unsupported
                        // scroll provider must never lead to a coordinate click.
                        return;
                    }
                    return;
                }
                if(Truth(ui.CompareElements(node,a.window.doc)))break;
                node=ui.ControlViewWalker.GetParentElement(node);
            }
            if(bottom&&into==null)throw new Stop("history_scroll");
        }
        static object NextPage(Profile a){
            if(a.cards.Count==0||a.end)return a.Page();
            var last=a.cards[a.cards.Count-1];
            Reveal(a,last.control,true);
            for(int i=0;i<7;i++){
                Thread.Sleep(480);
                var next=Scan(Bound(a.window,a.account,a.scope));
                if(next.end||next.cards.Count>a.cards.Count||
                    (next.cards.Count>0&&next.cards[next.cards.Count-1].key!=last.key))return next.Page();
            }
            throw new Stop("history_scroll");
        }
        static IUIAutomationElement ById(IUIAutomationElement doc,string id){
            return doc.FindFirst(Desc,ui.CreatePropertyCondition(30011,id));
        }
        static object OpenArticle(Profile a,string key){
            var entry=a.cards.Find(c=>c.key==key&&!c.duplicate);
            if(entry==null)throw new Stop("history_changed");
            if(Truth(entry.control.CurrentIsOffscreen))Reveal(a,entry.control,false);
            a.Check();
            string name=Label(entry.control);
            if(CardTitle(name)!=entry.title)throw new Stop("history_changed");
            InvokePublic(a.window,entry.control,name);
            var p=a.window;
            for(int i=0;i<23;i++){
                Thread.Sleep(240);p.Guard();
                string url;
                IUIAutomationElement doc,byline;
                try{
                    doc=CurrentDoc(p);
                    url=PublicLink(DocumentAddress(doc));
                    if(url=="")continue; // loading stub, verification screen or unsupported article
                    var title=ById(doc,"activity-name");
                    byline=ById(doc,"js_name");
                    if(byline==null||title==null||Label(byline)==""||Label(title)=="")continue;
                    if(Compact(Label(title))!=Compact(entry.title)||Label(byline)!=a.account)
                        throw new Stop("history_mismatch");
                }catch(Stop ex){if(ex.Message=="history_page_missing")continue;throw;}
                catch(COMException){continue;}
                p.doc=doc;
                bool returned=false;
                try{
                    p.Guard();
                    if(PublicLink(DocumentAddress(doc))!=url)throw new Stop("history_changed");
                    InvokePublic(p,byline,a.account);
                    WaitProfile(p,a.account,a.scope);returned=true;
                }catch(Stop){}catch(COMException){}
                return new{version=1,revision=2,code="history_article",scope=a.scope,account=a.account,
                    card=entry.key,title=entry.title,date=entry.date,url=url,returned=returned};
            }
            throw new Stop("history_article_missing");
        }
        internal static object History(string op,string account,string scope,string card){
            if(!Is(op,"begin","list","more","read")||(account??"").Length>128||
               (op!="begin"&&!Regex.IsMatch(scope??"",@"\A[A-F0-9]{64}\z"))||
               (op=="read"&&!Regex.IsMatch(card??"",@"\A[A-F0-9]{64}\z")))throw new Stop("request");
            Initialize();
            var a=Locate(account,op=="begin"?"":scope,op=="begin");
            if(op=="begin"){
                var tabs=Find(a.window.doc,Tab);
                for(int i=0;i<tabs.Length;i++){
                    var t=tabs.GetElement(i);
                    if(Label(t)!="文章"||!Available(t))continue;
                    var sel=Pattern(t,10010) as IUIAutomationSelectionItemPattern;
                    if(sel!=null&&!Truth(sel.CurrentIsSelected)){
                        a.Check();sel.Select();Thread.Sleep(550);
                    }
                    break;
                }
            }
            for(int i=0;i<6;i++){
                var page=Scan(Bound(a.window,a.account,a.scope));
                if(page.cards.Count>0||page.end){
                    if(op=="more")return NextPage(page);
                    if(op=="read")return OpenArticle(page,card);
                    return page.Page();
                }
                Thread.Sleep(300);
            }
            throw new Stop("history_cards");
        }
    }
}
