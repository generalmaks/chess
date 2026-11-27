using Matchmaking.Service;
using Matchmaking.Service.Matchmaking;

var builder = Host.CreateApplicationBuilder(args);
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddSingleton<MatchmakingQueue>();
builder.Services.AddHostedService<MatchmakingService>();

var host = builder.Build();
host.Run();