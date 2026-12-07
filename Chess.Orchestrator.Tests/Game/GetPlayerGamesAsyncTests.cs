using Chess.Model.Chess.Game;
using Chess.Model.Chess.Pieces.Chess;
using Chess.Orchestrator.Game;
using Moq;

namespace Chess.Orchestrator.Tests.Game;

public class GetPlayerGamesAsyncTests : GameOrchestratorTestBase
{
    [Fact]
    public async Task GetPlayerGamesAsync_ReturnsRequestedPageFromRepository()
    {
        var (orchestrator, repo) = CreateOrchestrator();
        for (var i = 0; i < 25; i++)
            repo.HistoryEntries.Add(Entry());

        var page = await orchestrator.GetPlayerGamesAsync(WhitePlayerId, GameHistoryFilter.None, page: 2, pageSize: 10);

        Assert.Equal(2, page.Page);
        Assert.Equal(10, page.PageSize);
        Assert.Equal(25, page.TotalCount);
        Assert.Equal(3, page.TotalPages);
        Assert.Equal(10, page.Items.Count);
    }

    [Theory]
    [InlineData(0, 1)]
    [InlineData(-5, 1)]
    public async Task GetPlayerGamesAsync_ClampsPageToAtLeastOne(int requested, int expected)
    {
        var (orchestrator, repo) = CreateOrchestrator();

        await orchestrator.GetPlayerGamesAsync(WhitePlayerId, GameHistoryFilter.None, requested, pageSize: 10);

        repo.Mock.Verify(r => r.GetPlayerGamesAsync(WhitePlayerId, It.IsAny<GameHistoryFilter>(), expected, 10, It.IsAny<CancellationToken>()));
    }

    [Theory]
    [InlineData(0, GameOrchestrator.DefaultPageSize)]
    [InlineData(500, GameOrchestrator.MaxPageSize)]
    public async Task GetPlayerGamesAsync_ClampsPageSize(int requested, int expected)
    {
        var (orchestrator, repo) = CreateOrchestrator();

        await orchestrator.GetPlayerGamesAsync(WhitePlayerId, GameHistoryFilter.None, page: 1, requested);

        repo.Mock.Verify(r => r.GetPlayerGamesAsync(WhitePlayerId, It.IsAny<GameHistoryFilter>(), 1, expected, It.IsAny<CancellationToken>()));
    }

    [Fact]
    public async Task GetPlayerGamesAsync_PassesFilterToRepository()
    {
        var (orchestrator, repo) = CreateOrchestrator();
        var filter = new GameHistoryFilter
        {
            Speed = GameSpeed.Blitz,
            Color = Team.Black,
            Outcome = GameOutcome.Loss,
            MinOpponentElo = 1100,
            MaxOpponentElo = 1500,
            Opponent = "bob",
            Sort = GameHistorySort.OpponentEloHighest,
        };

        await orchestrator.GetPlayerGamesAsync(WhitePlayerId, filter, page: 1, pageSize: 10);

        repo.Mock.Verify(r => r.GetPlayerGamesAsync(WhitePlayerId, filter, 1, 10, It.IsAny<CancellationToken>()));
    }

    [Fact]
    public async Task GetPlayerGamesAsync_SwapsInvertedEloRange()
    {
        var (orchestrator, repo) = CreateOrchestrator();

        await orchestrator.GetPlayerGamesAsync(WhitePlayerId, new GameHistoryFilter { MinOpponentElo = 1800, MaxOpponentElo = 1200 }, 1, 10);

        repo.Mock.Verify(r => r.GetPlayerGamesAsync(
            WhitePlayerId,
            It.Is<GameHistoryFilter>(f => f.MinOpponentElo == 1200 && f.MaxOpponentElo == 1800),
            1, 10, It.IsAny<CancellationToken>()));
    }

    [Theory]
    [InlineData("  bob  ", "bob")]
    [InlineData("   ", null)]
    [InlineData("", null)]
    public async Task GetPlayerGamesAsync_TrimsOpponentSearch(string requested, string? expected)
    {
        var (orchestrator, repo) = CreateOrchestrator();

        await orchestrator.GetPlayerGamesAsync(WhitePlayerId, new GameHistoryFilter { Opponent = requested }, 1, 10);

        repo.Mock.Verify(r => r.GetPlayerGamesAsync(
            WhitePlayerId, It.Is<GameHistoryFilter>(f => f.Opponent == expected), 1, 10, It.IsAny<CancellationToken>()));
    }

    [Fact]
    public async Task GetPlayerGamesAsync_CapsOpponentSearchLength()
    {
        var (orchestrator, repo) = CreateOrchestrator();

        await orchestrator.GetPlayerGamesAsync(WhitePlayerId, new GameHistoryFilter { Opponent = new string('a', 100) }, 1, 10);

        repo.Mock.Verify(r => r.GetPlayerGamesAsync(
            WhitePlayerId,
            It.Is<GameHistoryFilter>(f => f.Opponent!.Length == GameOrchestrator.MaxOpponentSearchLength),
            1, 10, It.IsAny<CancellationToken>()));
    }

    private static GameHistoryEntry Entry() => new()
    {
        Id = Guid.NewGuid(),
        CreatedAtUtc = DateTime.UtcNow,
        Result = GameResult.Ongoing,
        WhitePlayerId = WhitePlayerId,
        BlackPlayerId = BlackPlayerId,
        MoveCount = 0,
    };
}
