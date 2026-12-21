using System;
using Shiban;
class Tests {
    static void Check(bool valid) {if(!valid)throw new Exception("check failed");}
    static void Reject(string current,bool canSubmit,string code){
        try{Search.Permission(current,"北京大学",canSubmit);}catch(Stop ex){Check(ex.Message==code);return;}
        throw new Exception("unsafe input");
    }
    [MTAThread]
    public static void Main(){
        // Instantiate the actual COM client; do not enumerate desktop windows.
        Search.Initialize();
        Check(Search.WindowMatches("WeChatAppEx","Chrome_WidgetWin_0","微信"));
        Check(!Search.WindowMatches("Weixin","mmui::MainWindow","微信"));
        Check(!Search.WindowMatches("chrome","Chrome_WidgetWin_1","搜一搜"));
        Check(!Search.WindowMatches("WeChat","Chrome_WidgetWin_1","微信聊天"));
        Reject("另一个关键词",true,"occupied");
        Reject("",false,"no_submit");
        Search.Permission("", "北京大学",true);
        Search.Permission("北京大学","北京大学",false);
        Check(Search.Account("北京大学 微信号：PKU","北京")=="北京大学");
        Check(Search.Account("有人说北京大学","北京")=="");
        Check(Search.PublicLink("https://other.invalid/s/article1")=="");
        Check(Search.PublicLink("https://mp.weixin.qq.com/s?signature=private")=="");
        Check(Search.PublicLink("https://mp.weixin.qq.com/s/abC_D?pass_ticket=private")=="https://mp.weixin.qq.com/s/abC_D");
        Check(Search.PublicLink("https://mp.weixin.qq.com/s?__biz=abc&mid=123&idx=2&sn=aa&token=hidden")=="https://mp.weixin.qq.com/s?__biz=abc&mid=123&idx=2&sn=aa");
        Console.WriteLine("UI Automation no-focus policy and public WeChat results passed");
    }
}
