using System;
using Shiban;
class Tests {
    static void Check(bool valid) {if(!valid)throw new Exception("check failed");}
    // Probe only the read-only recognizer inside the hosted test browser.
    // Never call Run, change a field or activate a control.
    static void Fixture(int pid){
        Check(Environment.GetEnvironmentVariable("GITHUB_ACTIONS")=="true"&&
              Environment.GetEnvironmentVariable("RUNNER_ENVIRONMENT")=="github-hosted");
        using(var proc=System.Diagnostics.Process.GetProcessById(pid)){
            Check(proc.ProcessName=="chrome"&&proc.MainWindowTitle.Contains("Shiban UIA fixture"));
            Search.Initialize();
            try{
                if(proc.MainWindowTitle.Contains("profile cards")){
                    Search.CheckProfileFixture(proc.MainWindowHandle);
                    return;
                }
                var p=Search.Identify(proc.MainWindowHandle,pid);
                Console.WriteLine((p.discovery?"home":"other")+(p.CanSubmit()?"-button":"-no-button"));
            }catch(Stop stop){Console.WriteLine(stop.Message);}
        }
    }
    [MTAThread]
    public static void Main(string[] args){
        if(args.Length==1){Fixture(Int32.Parse(args[0]));return;}
        // Instantiate the actual COM client; do not enumerate desktop windows.
        Search.Initialize();
        Check(Search.WindowMatches("WeChatAppEx","Chrome_WidgetWin_0","微信"));
        Check(!Search.WindowMatches("Weixin","mmui::MainWindow","微信"));
        Check(!Search.WindowMatches("chrome","Chrome_WidgetWin_1","搜一搜"));
        Check(!Search.WindowMatches("WeChat","Chrome_WidgetWin_1","微信聊天"));
        // Both text-only and interactive category rows can identify Search.
        Check(Search.CategoryRow(true,true,5,true));
        Check(Search.CategoryRow(true,true,2,false));
        Check(!Search.CategoryRow(true,true,0,true));
        Check(!Search.CategoryRow(true,false,5,true));
        var field=new double[]{100,250,390,42};
        Check(Search.SameRow(field,new double[]{515,254,70,36}));
        Check(!Search.SameRow(field,new double[]{515,6,20,20}));
        Check(!Search.SameRow(field,new double[]{20,254,35,35}));
        Check(!Search.SameRow(field,null));
        Check(Search.SearchSurface(true,false,true,false,"搜索","",false,false));
        Check(Search.SearchSurface(false,true,true,false,"","搜一搜…",false,false));
        Check(Search.SearchSurface(false,true,true,false,"","",true,false));
        Check(Search.SearchSurface(true,false,false,false,"搜索","",false,false));
        Check(!Search.SearchSurface(false,false,true,true,"","",false,false));
        Check(Search.SearchSurface(false,false,true,true,"","",false,true,true));
        Check(!Search.SearchSurface(false,false,true,true,"","",false,false,true));
        Check(!Search.SearchSurface(false,false,true,true,"","发送消息",false,true,true));
        Check(!Search.SearchSurface(false,false,true,false,"搜索","",false,false));
        Check(!Search.SearchSurface(false,false,true,false,"","",true,false));
        Check(!Search.SearchSurface(true,true,true,true,"发送消息","",true,true));
        Check(!Search.SearchSurface(false,false,false,false,"搜一搜","",true,true));
        Check(!Search.SearchSurface(false,true,true,false,"","",false,false));
        Check(!Search.Dedicated("微信"));
        var monday=new DateTime(2026,12,21);
        Check(Search.CardDate("今天",monday)=="2026-12-21");
        Check(Search.CardDate("昨天",monday)=="2026-12-20");
        Check(Search.CardDate("昨天 20:15",monday)=="2026-12-20");
        Check(Search.CardDate("星期五 上午9:05",monday)=="2026-12-18");
        Check(Search.CardDate("今天 24:05",monday)=="");
        Check(Search.CardDate("星期五",monday)=="2026-12-18");
        Check(Search.CardDate("12月31日",new DateTime(2026,1,2))=="2025-12-31");
        Check(Search.CardDate("2024年2月29日",monday)=="2024-02-29");
        Check(Search.CardDate("2月30日",monday)=="");
        Check(Search.CardTitle("今日简报 阅读 3.0万 赞 52")=="今日简报");
        Check(Search.CardTitle("公告\n阅读 935")=="公告");
        Check(Search.TimelineDate("12月21日",monday,"2026-01-03")=="2025-12-21");
        Check(Search.TimelineDate("11月5日",monday,"2025-12-21")=="2025-11-05");
        Check(Search.AddressField("原文地址：https://mp.weixin.qq.com/s/ABCDE?token=hidden")=="https://mp.weixin.qq.com/s/ABCDE");
        Check(Search.AddressField("https://mp.weixin.qq.com/s/test1\nhttps://mp.weixin.qq.com/s/test2")=="");
        Check(Search.AddressField("https://example.org/?next=https://mp.weixin.qq.com/s/test1")=="");
        Check(Search.CardAddress("往期通讯 阅读 88原文链接：https://mp.weixin.qq.com/s/text-permalink?sessionid=omit")=="https://mp.weixin.qq.com/s/text-permalink");
        Check(Search.CardAddress("往期通讯 阅读 88推荐：https://mp.weixin.qq.com/s/ABCDE")=="");
        Check(Search.CardAddress("往期通讯 阅读 88原文链接：https://example.org/?next=https://mp.weixin.qq.com/s/ABCDE")=="");
        Check(Search.CardTitle("私信")=="");
        Check(Search.CardTitle("已关注 阅读 100")=="");
        Check(Search.CardTitle("展开合集")=="");
        Check(Search.NextScroll(0,20,false)==20);
        Check(Search.NextScroll(95,20,false)==100);
        Check(Search.NextScroll(95,20,true)==0);
        Check(Search.RearmPosition(20)==90);
        Check(Search.RearmPosition(90)==65);
        try{Search.NextScroll(1,0,false);Check(false);}catch(Stop e){Check(e.Message=="history_scroll");}
        const string profile="weixin://resourceid/SubscriptionProfile/profile.html?userName=gh_example";
        Check(Search.ProfileKey(profile).Length==64);
        Check(Search.ProfileKey(profile)==Search.ProfileKey(profile+"&from=other"));
        Check(Search.ProfileKey(profile)!=Search.ProfileKey(profile+"2"));
        Check(Search.ProfileKey(profile+"&userName=gh_test")=="");
        Check(Search.ProfileKey(profile.Replace("weixin:", "https:"))=="");
        Check(Search.ProfileKey(profile.Replace("SubscriptionProfile","Other"))=="");
        Check(Search.PublicLink("https://mp.weixin.qq.com/s/index.html")=="");
        var longUrl="https://mp.weixin.qq.com/s?__biz=sample&mid=60&idx=1&sn=abc&sessionid="+new String('x',5000);
        Check(Search.PublicLink(longUrl)=="https://mp.weixin.qq.com/s?__biz=sample&mid=60&idx=1&sn=abc");
        const string home="weixin://resourceid/Search/app.html?isHomePage=1&lang=zh_CN&query=";
        const string names="全部 视频号 文章 表情 公众号 小程序 朋友圈";
        const string input="weixin-search-input";
        Check(Search.TrustedWebArea("Chrome","RootWebArea",home));
        Check(!Search.TrustedWebArea("Chrome","RootWebArea","weixin://resourceid/Chat/app.html"));
        Check(!Search.TrustedWebArea("Chrome","toolbar",home));
        Check(!Search.TrustedWebArea("Win32","RootWebArea",home));
        Check(Search.EmbeddedField("RootWebArea",home,"搜一搜",input,"展开更多 清空 "+names,"搜索",true));
        Check(!Search.EmbeddedField("RootWebArea",home,"搜一搜",input,"发送消息 "+names,"搜索",true));
        Check(!Search.EmbeddedField("RootWebArea","","搜一搜",input,"展开更多 清空 "+names,"搜索",true));
        int probes=0,waits=0;
        var expected=new Search.Panel();
        Check(Search.AwaitPage(()=>{
            probes++;
            if(probes==1)throw new Stop("document");
            if(probes==2)throw new Stop("document_hidden");
            return expected;
        },ms=>{waits++;})==expected&&probes==3&&waits==2);
        foreach(string reason in new[]{"document","busy","changed","multiple","documents","buttons","field_type","occupied"}){
            probes=0;
            try{Search.AwaitPage(()=>{probes++;throw new Stop(reason);},ms=>{});throw new Exception("expected failure");}
            catch(Stop ex){Check(ex.Message==reason&&probes==(reason=="document"?6:1));}
        }
        Check(Search.EmbeddedField("RootWebArea",home,"搜一搜",input,names,"搜索",true));
        Check(Search.EmbeddedField("RootWebArea",home,"搜一搜",input,names.Replace(" ","  "),"搜索",true));
        Check(!Search.EmbeddedField("RootWebArea",home,"搜一搜","address",names,"搜索",true));
        Check(!Search.EmbeddedField("RootWebArea",home,"搜一搜",input,"消息","搜索",true));
        Check(!Search.EmbeddedField("RootWebArea",home,"搜一搜",input,names,"搜索",false));
        Check(!Search.EmbeddedField("RootWebArea","https://other.invalid/Search/app.html","搜一搜",input,names,"搜索",true));
        Check(!Search.EmbeddedField("RootWebArea","weixin://resourceid/Other/app.html","搜一搜",input,names,"搜索",true));
        Check(Search.EmbeddedField("RootWebArea","weixin://resourceid/Search/app.html","示例大学 - 搜一搜",input,"","搜索",false));
        Check(Search.ResultQuery("示例大学 - 搜一搜")=="示例大学");
        Check(Search.ResultQuery("示例大学 - 搜一搜 - 其他")=="");
        var page=new Search.Panel{embedded=true,resultQuery="示例大学"};
        Check(page.MatchesResults("示例大学")&&!page.MatchesResults("示例学院"));
        page.discovery=true;
        Check(!page.MatchesResults("示例大学"));
        Check(Search.Account("示例大学 公众号 账号描述:","示例大学")=="示例大学");
        Check(Search.Account("示例大学 视频号 账号描述:","示例大学")=="");
        try{Search.RequireResult(page,"示例大学","示例大学");throw new Exception("home accepted");}
        catch(Stop ex){Check(ex.Message=="no_results_page");}
        page.discovery=false;
        Search.RequireResult(page,"示例大学","示例大学");
        try{Search.RequireResult(page,"示例大学","其他");throw new Exception("wrong query accepted");}
        catch(Stop ex){Check(ex.Message=="no_results_page");}
        Check(Search.Account("北京大学 微信号：PKU","北京")=="北京大学");
        Check(Search.Account("有人说北京大学","北京")=="");
        Check(Search.PublicLink("https://other.invalid/s/article1")=="");
        Check(Search.PublicLink("https://mp.weixin.qq.com/s?signature=private")=="");
        Check(Search.PublicLink("https://mp.weixin.qq.com/s/abC_D?pass_ticket=private")=="https://mp.weixin.qq.com/s/abC_D");
        Check(Search.PublicLink("https://mp.weixin.qq.com/s?__biz=abc&mid=123&idx=2&sn=aa&token=hidden")=="https://mp.weixin.qq.com/s?__biz=abc&mid=123&idx=2&sn=aa");
        Console.WriteLine("UI Automation no-focus policy and public WeChat results passed");
    }
}

namespace Shiban {
    static partial class Search {
        // Test-only, synthetic Chrome document. The production entry point still requires a
        // verified inactive WeChat window and a bound public profile URL.
        internal static void CheckProfileFixture(IntPtr handle){
            var doc=SingleVisible(Find(ui.ElementFromHandle(handle),Document),"documents");
            if(doc==null)throw new Exception("missing fixture");
            bool hidden=false;
            var root=ui.ElementFromHandle(handle);
            // No real WeChat resource should match a local Chrome page.
            if(WebArea(root,ref hidden,PublicWebView)!=null)throw new Exception("accepted unrelated page");
            var raw=WebArea(root,ref hidden,e=>e.CurrentControlType==Document&&
                Label(e)=="Shiban UIA fixture profile cards"&&DocumentAddress(e).StartsWith("file:",StringComparison.OrdinalIgnoreCase));
            if(raw==null||!Truth(ui.CompareElements(raw,doc)))throw new Exception("raw search missed visible fixture");
            var profile=new Profile{account="Campus",scope=new string('A',64)};
            ReadCards(profile,ProfileFields(doc),new DateTime(2026,12,21));
            var list=ListScroll(doc,profile.cards);
            if(list==null)throw new Exception("no common list provider");
            var front=GetForegroundWindow();
            Action guard=()=>{if(GetForegroundWindow()!=front)throw new Exception("focus changed");};
            object answer;
            if(profile.cards.Count==10&&!profile.end){
                if(list.CurrentVerticalScrollPercent<99.99)throw new Exception("fixture did not start at bottom");
                answer=AdvanceList(list,profile.Cursor(),false,guard,()=>{
                    guard();
                    var fresh=new Profile{account=profile.account,scope=profile.scope};
                    ReadCards(fresh,ProfileFields(doc),new DateTime(2026,12,21));
                    guard();
                    return fresh;
                });
            }else{
                MoveList(list,50,guard);
                System.Threading.Thread.Sleep(250);
                var before=list.CurrentVerticalScrollPercent;
                RelativePage(list,false,guard);
                System.Threading.Thread.Sleep(350);
                guard();
                if(list.CurrentVerticalScrollPercent<=before)throw new Exception("relative page did not move");
                answer=profile.Page();
            }
            var json=new System.Web.Script.Serialization.JavaScriptSerializer().Serialize(answer);
            Console.OutputEncoding=new System.Text.UTF8Encoding(false);
            Console.WriteLine(json);
        }
    }
}
