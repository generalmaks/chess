using Chess.Model.Chess.Game;
using Chess.Model.Player;
using Chess.Orchestrator.Matchmaking;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Moq;

namespace Chess.Api.Tests.Support;

public class ChessApiFactory : WebApplicationFactory<Program>
{
    public class Switchboard
    {
        public IGameOrchestrator GameOrchestrator { get; set; } = Mock.Of<IGameOrchestrator>();
        public IPlayerOrchestrator PlayerOrchestrator { get; set; } = Mock.Of<IPlayerOrchestrator>();
    }

    public ChessApiFactory()
    {
        Program.StartupFactory = config => new TestStartup(config);
    }
    
    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseSetting("Jwt:Key", "chess-api-tests-signing-key-not-a-secret-0123456789abcdef");
        builder.UseSetting("Jwt:Issuer", "chess-api-tests");
        builder.UseSetting("Jwt:Audience", "chess-api-tests");
        builder.UseSetting("Jwt:ExpiryMinutes", "60");
    }

    public Switchboard Mocks => Services.GetRequiredService<Switchboard>();

    // The real in-memory queue: MatchmakingService runs in the test host too.
    public IMatchmakingQueue MatchmakingQueue => Services.GetRequiredService<IMatchmakingQueue>();

    public (Mock<IGameOrchestrator> GameOrchestrator, Mock<IPlayerOrchestrator> PlayerOrchestrator) ResetMocks()
    {
        var gameOrchestrator = new Mock<IGameOrchestrator>();
        var playerOrchestrator = new Mock<IPlayerOrchestrator>();
        Mocks.GameOrchestrator = gameOrchestrator.Object;
        Mocks.PlayerOrchestrator = playerOrchestrator.Object;
        return (gameOrchestrator, playerOrchestrator);
    }
}
