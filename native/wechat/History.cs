using System;
using System.Collections.Generic;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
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
                var item=new Entry{date=date,title=title,key=key,control=e,url=CardAddress(e)};
                seen.Add(key,item);a.cards.Add(item);
            }
            if(!section)throw new Stop("history_cards");
        }
        // Only read addresses exposed on the card or a single unambiguous
        // descendant. Never invoke a card, tab, link, or byline.
        static string CardAddress(IUIAutomationElement e){
            string link=PublicLink(DocumentAddress(e));
            if(link!="")return link;
            var children=Find(e,Link);
            if(children==null||children.Length>8)return "";
            for(int i=0;i<children.Length;i++){
                var next=PublicLink(DocumentAddress(children.GetElement(i)));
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
        internal static object History(string account,string scope){
            if((account??"").Length>128||(!String.IsNullOrEmpty(scope)&&
                !Regex.IsMatch(scope,@"\A[A-F0-9]{64}\z")))throw new Stop("request");
            Initialize();
            var windows=new List<IntPtr>();
            EnumWindows((h,d)=>{int pid;try{if(Candidate(h,out pid))windows.Add(h);}catch{}return true;},IntPtr.Zero);
            object found=null;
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
                        page=Scan(profile).Page();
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
            return found;
        }
    }
}
