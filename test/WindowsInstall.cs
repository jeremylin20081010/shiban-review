// Test entry point only. Never included in the distributed host.
using System;
using Shiban;
class InstallerFixture {
    public static int Main(string[] args){
        if(Environment.GetEnvironmentVariable("GITHUB_ACTIONS")!="true"||
            Environment.GetEnvironmentVariable("RUNNER_ENVIRONMENT")!="github-hosted"||args.Length!=1)return 2;
        if(args[0]=="sample"){
            Console.OutputEncoding=new System.Text.UTF8Encoding(false);
            var result=new Search.Results();
            result.accounts.Add(Search.Account("示例大学 公众号 账号描述:","示例"));
            Console.WriteLine(new System.Web.Script.Serialization.JavaScriptSerializer().Serialize(
              new object[]{result,Host.Failure("field_type",0),Host.Failure("field_type",2)}));
            return 0;
        }
        if(args[0].StartsWith("check-")){
            try{Host.Verify(args[0].Substring(6));}
            catch(Exception e){Console.WriteLine(e.Message.Split(' ')[0]);return 1;}
        }else Host.Install(args[0],args[0]=="remove");
        return 0;
    }
}
