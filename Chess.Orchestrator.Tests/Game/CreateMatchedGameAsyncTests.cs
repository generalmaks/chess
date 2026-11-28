using Chess.Model.Chess.Game;
using Chess.Model.Chess.Pieces.Chess;
using Chess.Orchestrator.Game;

namespace Chess.Orchestrator.Tests.Game;

public class CreateMatchedGameAsyncTests : GameOrchestratorTestBase
{
    private static readonly TimeControl Blitz = TimeControl.Create(TimeSpan.FromMinutes(3), TimeSpan.FromSeconds(2));

    [Fact]
    public async Task CreateMatchedGameAsync_SeatsBothPlayersAndPersistsThem()
    {
        var (orchestrator, repo, _) = CreateOrchestratorWithPlayers(whiteRating: 1300, blackRating: 1250);

        var game = await orchestrator.CreateMatchedGameAsync(WhitePlayerId, BlackPlayerId, Blitz);

        Assert.True(game.BothPlayersJoined);
        Assert.Equivalent(new[] { WhitePlayerId, BlackPlayerId }, new[] { game.WhitePlayerId!.Value, game.BlackPlayerId!.Value });

        var added = Assert.Single(repo.AddedGames);
        Assert.Equal(game.WhitePlayerId, added.WhitePlayerId);
        Assert.Equal(game.BlackPlayerId, added.BlackPlayerId);
    }

    [Fact]
    public async Task CreateMatchedGameAsync_RecordsStartingRatings()
    {
        var (orchestrator, repo, _) = CreateOrchestratorWithPlayers(whiteRating: 1300, blackRating: 1250);

        var game = await orchestrator.CreateMatchedGameAsync(WhitePlayerId, BlackPlayerId, Blitz);

        var added = Assert.Single(repo.AddedGames);
        var expectedWhiteElo = game.WhitePlayerId == WhitePlayerId ? 1300 : 1250;
        var expectedBlackElo = game.WhitePlayerId == WhitePlayerId ? 1250 : 1300;
        Assert.Equal(expectedWhiteElo, added.WhiteEloBefore);
        Assert.Equal(expectedBlackElo, added.BlackEloBefore);
    }

    [Fact]
    public async Task CreateMatchedGameAsync_AssignsColoursRandomly()
    {
        var (orchestrator, _, _) = CreateOrchestratorWithPlayers();

        var whiteCounts = new HashSet<Guid>();
        for (var i = 0; i < 50; i++)
        {
            var game = await orchestrator.CreateMatchedGameAsync(WhitePlayerId, BlackPlayerId, Blitz);
            whiteCounts.Add(game.WhitePlayerId!.Value);
        }

        Assert.Equal(2, whiteCounts.Count);
    }

    [Fact]
    public async Task CreateMatchedGameAsync_StartsClockImmediately()
    {
        var (orchestrator, repo, time) = CreateOrchestratorWithClock();

        var game = await orchestrator.CreateMatchedGameAsync(WhitePlayerId, BlackPlayerId, TimeControl.Create(TimeSpan.FromMinutes(1), TimeSpan.Zero));
        time.Advance(TimeSpan.FromMinutes(1) + TimeSpan.FromSeconds(1));

        var ended = await orchestrator.CheckTimeoutAsync(game.Id);

        Assert.NotNull(ended);
        Assert.Equal(GameResult.BlackWonOnTime, ended!.State.Result);
    }

    [Fact]
    public async Task CreateMatchedGameAsync_OnlyMatchedPlayersCanJoin()
    {
        var (orchestrator, _, _) = CreateOrchestratorWithPlayers();
        var game = await orchestrator.CreateMatchedGameAsync(WhitePlayerId, BlackPlayerId, Blitz);

        var (_, whiteTeam) = await orchestrator.JoinAsync("white-conn", game.Id, game.WhitePlayerId!.Value);
        var (_, blackTeam) = await orchestrator.JoinAsync("black-conn", game.Id, game.BlackPlayerId!.Value);

        Assert.Equal(Team.White, whiteTeam);
        Assert.Equal(Team.Black, blackTeam);
        await Assert.ThrowsAsync<GameFullException>(() => orchestrator.JoinAsync("stranger-conn", game.Id, Guid.NewGuid()));
    }

    [Fact]
    public async Task CreateMatchedGameAsync_PersistsTimeControl()
    {
        var (orchestrator, repo, _) = CreateOrchestratorWithPlayers(whiteRating: 1300, blackRating: 1250);

        await orchestrator.CreateMatchedGameAsync(WhitePlayerId, BlackPlayerId, Blitz);

        var added = Assert.Single(repo.AddedGames);
        Assert.Equal(180, added.InitialSeconds);
        Assert.Equal(2, added.IncrementSeconds);
    }
}
