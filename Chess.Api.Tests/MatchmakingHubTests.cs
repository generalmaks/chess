using Chess.Api.Game;
using Chess.Api.Tests.Support;
using Chess.Model.Chess.Game;
using Chess.Model.Player;
using Chess.Orchestrator.Game;
using Microsoft.AspNetCore.Http.Connections;
using Microsoft.AspNetCore.SignalR;
using Microsoft.AspNetCore.SignalR.Client;
using Moq;

namespace Chess.Api.Tests;

public class MatchmakingHubTests(ChessApiFactory factory) : IClassFixture<ChessApiFactory>, IAsyncLifetime
{
    private readonly List<HubConnection> _connections = [];

    public Task InitializeAsync() => Task.CompletedTask;

    public async Task DisposeAsync()
    {
        foreach (var connection in _connections)
            await connection.DisposeAsync();
    }

    [Fact]
    public async Task JoinQueue_AddsPlayerToQueue()
    {
        var (_, playerOrchestrator) = factory.ResetMocks();
        var (token, playerId, _) = await RegisterWithEloAsync(playerOrchestrator, 1450);

        var connection = await ConnectAsync(token);
        await connection.InvokeAsync("JoinQueue", 3, 2);

        Assert.True(factory.MatchmakingQueue.Contains(playerId));
    }

    [Fact]
    public async Task JoinQueue_InvalidTimeControl_ThrowsHubException()
    {
        var (_, playerOrchestrator) = factory.ResetMocks();
        var (token, playerId, _) = await RegisterWithEloAsync(playerOrchestrator, 1200);

        var connection = await ConnectAsync(token);

        await Assert.ThrowsAsync<HubException>(() => connection.InvokeAsync("JoinQueue", 0, 0));
        Assert.False(factory.MatchmakingQueue.Contains(playerId));
    }

    [Fact]
    public async Task LeaveQueue_RemovesPlayer()
    {
        var (_, playerOrchestrator) = factory.ResetMocks();
        var (token, playerId, _) = await RegisterWithEloAsync(playerOrchestrator, 1200);

        var connection = await ConnectAsync(token);
        await connection.InvokeAsync("JoinQueue", 3, 2);
        await connection.InvokeAsync("LeaveQueue");

        Assert.False(factory.MatchmakingQueue.Contains(playerId));
    }

    [Fact]
    public async Task LeaveQueue_FromOtherTab_KeepsPlayerQueued()
    {
        var (_, playerOrchestrator) = factory.ResetMocks();
        var (token, playerId, _) = await RegisterWithEloAsync(playerOrchestrator, 1200);

        var queuedTab = await ConnectAsync(token);
        var otherTab = await ConnectAsync(token);
        await queuedTab.InvokeAsync("JoinQueue", 3, 2);
        await otherTab.InvokeAsync("LeaveQueue");

        Assert.True(factory.MatchmakingQueue.Contains(playerId));
        await queuedTab.InvokeAsync("LeaveQueue");
    }

    [Fact]
    public async Task Disconnect_WhileQueued_RemovesPlayer()
    {
        var (_, playerOrchestrator) = factory.ResetMocks();
        var (token, playerId, _) = await RegisterWithEloAsync(playerOrchestrator, 1200);

        var connection = await ConnectAsync(token);
        await connection.InvokeAsync("JoinQueue", 3, 2);
        await connection.StopAsync();

        await WaitUntilAsync(() => !factory.MatchmakingQueue.Contains(playerId));
    }

    [Fact]
    public async Task TwoCloseRatedPlayers_AreMatchedAndBothReceiveGameId()
    {
        var (orchestrator, playerOrchestrator) = factory.ResetMocks();
        var (tokenA, playerA, _) = await RegisterWithEloAsync(playerOrchestrator, 1200);
        var (tokenB, playerB, _) = await RegisterWithEloAsync(playerOrchestrator, 1220);
        var gameId = Guid.NewGuid().ToString("N");
        orchestrator
            .Setup(o => o.CreateMatchedGameAsync(It.IsAny<Guid>(), It.IsAny<Guid>(), It.IsAny<TimeControl>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new GameRoom(gameId).ToGame());

        var connectionA = await ConnectAsync(tokenA);
        var connectionB = await ConnectAsync(tokenB);
        var matchA = new TaskCompletionSource<MatchFoundDto>();
        var matchB = new TaskCompletionSource<MatchFoundDto>();
        connectionA.On<MatchFoundDto>("MatchFound", m => matchA.TrySetResult(m));
        connectionB.On<MatchFoundDto>("MatchFound", m => matchB.TrySetResult(m));

        // A time control no other test uses, so leftovers from other tests can't be paired with these players.
        await connectionA.InvokeAsync("JoinQueue", 7, 3);
        await connectionB.InvokeAsync("JoinQueue", 7, 3);

        Assert.Equal(gameId, (await matchA.Task.WaitAsync(TimeSpan.FromSeconds(5))).GameId);
        Assert.Equal(gameId, (await matchB.Task.WaitAsync(TimeSpan.FromSeconds(5))).GameId);

        var expected = TimeControl.Create(TimeSpan.FromMinutes(7), TimeSpan.FromSeconds(3));
        orchestrator.Verify(o => o.CreateMatchedGameAsync(
            It.Is<Guid>(id => id == playerA || id == playerB),
            It.Is<Guid>(id => id == playerA || id == playerB),
            expected,
            It.IsAny<CancellationToken>()), Times.Once);
        Assert.False(factory.MatchmakingQueue.Contains(playerA));
        Assert.False(factory.MatchmakingQueue.Contains(playerB));
    }

    private async Task<(string Token, Guid PlayerId, string Username)> RegisterWithEloAsync(Mock<IPlayerOrchestrator> playerOrchestrator, int elo)
    {
        var registered = await AuthTestHelper.RegisterAsync(factory.CreateClient(), playerOrchestrator);
        playerOrchestrator
            .Setup(p => p.GetPlayerAsync(registered.PlayerId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new Model.Player.Player
            {
                Id = registered.PlayerId,
                Username = registered.Username,
                PasswordHash = "hash",
                CreatedAtUtc = DateTime.UtcNow,
                EloRating = elo,
            });
        return registered;
    }

    private static async Task WaitUntilAsync(Func<bool> condition)
    {
        var deadline = DateTime.UtcNow + TimeSpan.FromSeconds(5);
        while (!condition())
        {
            if (DateTime.UtcNow > deadline)
                throw new TimeoutException("Condition was not met within 5 seconds.");
            await Task.Delay(20);
        }
    }

    private async Task<HubConnection> ConnectAsync(string accessToken)
    {
        var connection = new HubConnectionBuilder()
            .WithUrl(new Uri(factory.Server.BaseAddress, "/hubs/chess"), HttpTransportType.LongPolling, options =>
            {
                options.HttpMessageHandlerFactory = _ => factory.Server.CreateHandler();
                options.AccessTokenProvider = () => Task.FromResult<string?>(accessToken);
            })
            .Build();
        _connections.Add(connection);
        await connection.StartAsync();
        return connection;
    }
}
