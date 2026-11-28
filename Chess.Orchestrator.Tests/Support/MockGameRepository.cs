using Chess.Model.Chess.Game;
using Chess.Model.Chess.Pieces.Chess;
using Moq;

namespace Chess.Orchestrator.Tests.Support;

// Wraps a Moq mock of IGameRepository so tests can assert what would have been persisted
// without touching a real database, ChessDbContext, or the EF InMemory provider.
public class MockGameRepository
{
    public Mock<IGameRepository> Mock { get; } = new();
    public IGameRepository Object => Mock.Object;

    public List<TrackedGame> AddedGames { get; } = [];
    public List<RecordedMove> AddedMoves { get; } = [];

    public List<GameHistoryEntry> HistoryEntries { get; } = [];

    public GameReview? ReviewGame { get; set; }

    public MockGameRepository()
    {
        Mock.Setup(r => r.GetGameForReviewAsync(It.IsAny<Guid>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(() => ReviewGame);

        Mock.Setup(r => r.GetPlayerGamesAsync(It.IsAny<Guid>(), It.IsAny<GameHistoryFilter>(), It.IsAny<int>(), It.IsAny<int>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync((Guid _, GameHistoryFilter _, int page, int pageSize, CancellationToken _) => new PagedResult<GameHistoryEntry>
            {
                Items = HistoryEntries.Skip((page - 1) * pageSize).Take(pageSize).ToList(),
                Page = page,
                PageSize = pageSize,
                TotalCount = HistoryEntries.Count,
            });

        Mock.Setup(r => r.AddGameAsync(It.IsAny<NewGame>(), It.IsAny<CancellationToken>()))
            .Callback<NewGame, CancellationToken>((game, _) => AddedGames.Add(new TrackedGame
            {
                Id = game.Id,
                CreatedAtUtc = game.CreatedAtUtc,
                InitialSeconds = game.InitialSeconds,
                IncrementSeconds = game.IncrementSeconds,
                WhitePlayerId = game.WhitePlayerId,
                BlackPlayerId = game.BlackPlayerId,
            }))
            .Returns(Task.CompletedTask);

        Mock.Setup(r => r.AddMoveAsync(It.IsAny<RecordedMove>(), It.IsAny<CancellationToken>()))
            .Callback<RecordedMove, CancellationToken>((move, _) => AddedMoves.Add(move))
            .Returns(Task.CompletedTask);

        Mock.Setup(r => r.AssignPlayerAsync(It.IsAny<Guid>(), It.IsAny<Team>(), It.IsAny<Guid>(), It.IsAny<CancellationToken>()))
            .Callback<Guid, Team, Guid, CancellationToken>((gameId, team, playerId, _) =>
            {
                var game = AddedGames.Single(g => g.Id == gameId);
                if (team == Team.White) game.WhitePlayerId = playerId;
                else game.BlackPlayerId = playerId;
            })
            .Returns(Task.CompletedTask);

        Mock.Setup(r => r.SetStartingRatingsAsync(It.IsAny<Guid>(), It.IsAny<int>(), It.IsAny<int>(), It.IsAny<CancellationToken>()))
            .Callback<Guid, int, int, CancellationToken>((gameId, whiteEloBefore, blackEloBefore, _) =>
            {
                var game = AddedGames.Single(g => g.Id == gameId);
                game.WhiteEloBefore = whiteEloBefore;
                game.BlackEloBefore = blackEloBefore;
            })
            .Returns(Task.CompletedTask);

        Mock.Setup(r => r.EndGameAsync(It.IsAny<Guid>(), It.IsAny<GameResult>(), It.IsAny<DateTime>(), It.IsAny<int?>(), It.IsAny<int?>(), It.IsAny<CancellationToken>()))
            .Callback<Guid, GameResult, DateTime, int?, int?, CancellationToken>((gameId, result, endedAtUtc, whiteEloAfter, blackEloAfter, _) =>
            {
                var game = AddedGames.Single(g => g.Id == gameId);
                game.Result = result;
                game.EndedAtUtc = endedAtUtc;
                game.WhiteEloAfter = whiteEloAfter;
                game.BlackEloAfter = blackEloAfter;
            })
            .Returns(Task.CompletedTask);
    }
}
