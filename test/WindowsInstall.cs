// Test entry point only. Never included in the distributed host.
using System;
using Shiban;
class InstallerFixture {
    public static int Main(string[] args){
        if(Environment.GetEnvironmentVariable("GITHUB_ACTIONS")!="true"||
            Environment.GetEnvironmentVariable("RUNNER_ENVIRONMENT")!="github-hosted"||args.Length!=1)return 2;
        Host.Install(args[0],args[0]=="remove");
        return 0;
    }
}
