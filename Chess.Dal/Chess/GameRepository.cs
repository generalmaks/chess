using Chess.Model.Chess.Game;
using Chess.Model.Chess.Pieces.Chess;
using Microsoft.EntityFrameworkCore;

namespace Chess.Dal.Chess;

public class GameRepository(ChessDbContext db) : IGameRepository
{
    private static readonly GameResult[] WhiteWins =
    [
        GameResult.WhiteWonByCheckmate, GameResult.WhiteWonByResignation,
        GameResult.WhiteWonByAbandonment, GameResult.WhiteWonOnTime,
    ];

    private static readonly GameResult[] BlackWins =
    [
        GameResult.BlackWonByCheckmate, GameResult.BlackWonByResignation,
        GameResult.BlackWonByAbandonment, GameResult.BlackWonOnTime,
    ];

    private static readonly GameResult[] Draws =
    [
        GameResult.StalemateDraw, GameResult.FiftyMoveRuleDraw, GameResult.DrawByAgreement,
        GameResult.InsufficientMaterialDraw, GameResult.ThreefoldRepetitionDraw,
        GameResult.TimeoutInsufficientMaterialDraw,
    ];

    public async Task<PagedResult<GameHistoryEntry>> GetPlayerGamesAsync(
        Guid playerId, GameHistoryFilter filter, int page, int pageSize, CancellationToken ct = default)
    {
        var query = ApplyFilter(
            db.Games.AsNoTracking().Where(g => g.WhitePlayerId == playerId || g.BlackPlayerId == playerId),
            playerId,
            filter);

        var totalCount = await query.CountAsync(ct);

        var items = await ApplySort(query, playerId, filter.Sort)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .Select(g => new GameHistoryEntry
            {
                Id = g.Id,
                CreatedAtUtc = g.CreatedAtUtc,
                EndedAtUtc = g.EndedAtUtc,
                Result = g.Result,
                WhitePlayerId = g.WhitePlayerId,
                WhitePlayerName = g.WhitePlayer!.Username,
                BlackPlayerId = g.BlackPlayerId,
                BlackPlayerName = g.BlackPlayer!.Username,
                WhiteEloBefore = g.WhiteEloBefore,
                BlackEloBefore = g.BlackEloBefore,
                WhiteEloAfter = g.WhiteEloAfter,
                BlackEloAfter = g.BlackEloAfter,
                MoveCount = g.Moves.Count,
                InitialSeconds = g.InitialSeconds,
                IncrementSeconds = g.IncrementSeconds,
            })
            .ToListAsync(ct);

        return new PagedResult<GameHistoryEntry>
        {
            Items = items,
            Page = page,
            PageSize = pageSize,
            TotalCount = totalCount,
        };
    }

    private static IQueryable<GameDao> ApplyFilter(IQueryable<GameDao> query, Guid playerId, GameHistoryFilter filter)
    {
        if (filter.Color is Team.White)
            query = query.Where(g => g.WhitePlayerId == playerId);
        else if (filter.Color is Team.Black)
            query = query.Where(g => g.BlackPlayerId == playerId);

        if (filter.Speed is { } speed)
        {
            if (GameSpeeds.Bounds(speed) is var (from, to))
            {
                query = query.Where(g => g.InitialSeconds != null
                    && g.InitialSeconds + GameSpeeds.IncrementMovesEstimate * (g.IncrementSeconds ?? 0) >= from
                    && g.InitialSeconds + GameSpeeds.IncrementMovesEstimate * (g.IncrementSeconds ?? 0) < to);
            }
            else
            {
                query = query.Where(g => g.InitialSeconds == null);
            }
        }

        query = filter.Outcome switch
        {
            GameOutcome.Win => query.Where(g =>
                (g.WhitePlayerId == playerId && WhiteWins.Contains(g.Result))
                || (g.BlackPlayerId == playerId && BlackWins.Contains(g.Result))),
            GameOutcome.Loss => query.Where(g =>
                (g.WhitePlayerId == playerId && BlackWins.Contains(g.Result))
                || (g.BlackPlayerId == playerId && WhiteWins.Contains(g.Result))),
            GameOutcome.Draw => query.Where(g => Draws.Contains(g.Result)),
            _ => query,
        };

        // The opponent's rating when the game started.
        if (filter.MinOpponentElo is { } min)
            query = query.Where(g => (g.WhitePlayerId == playerId ? g.BlackEloBefore : g.WhiteEloBefore) >= min);
        if (filter.MaxOpponentElo is { } max)
            query = query.Where(g => (g.WhitePlayerId == playerId ? g.BlackEloBefore : g.WhiteEloBefore) <= max);

        if (!string.IsNullOrWhiteSpace(filter.Opponent))
        {
            var pattern = $"%{EscapeLike(filter.Opponent.Trim())}%";
            query = query.Where(g => EF.Functions.ILike(
                (g.WhitePlayerId == playerId ? g.BlackPlayer!.Username : g.WhitePlayer!.Username) ?? "",
                pattern,
                "\\"));
        }

        return query;
    }

    private static IQueryable<GameDao> ApplySort(IQueryable<GameDao> query, Guid playerId, GameHistorySort sort) => sort switch
    {
        GameHistorySort.Oldest => query.OrderBy(g => g.CreatedAtUtc),
        // Games without a rating (e.g. against a guest) go last either way.
        GameHistorySort.OpponentEloHighest => query
            .OrderBy(g => (g.WhitePlayerId == playerId ? g.BlackEloBefore : g.WhiteEloBefore) == null)
            .ThenByDescending(g => g.WhitePlayerId == playerId ? g.BlackEloBefore : g.WhiteEloBefore)
            .ThenByDescending(g => g.CreatedAtUtc),
        GameHistorySort.OpponentEloLowest => query
            .OrderBy(g => (g.WhitePlayerId == playerId ? g.BlackEloBefore : g.WhiteEloBefore) == null)
            .ThenBy(g => g.WhitePlayerId == playerId ? g.BlackEloBefore : g.WhiteEloBefore)
            .ThenByDescending(g => g.CreatedAtUtc),
        GameHistorySort.MostMoves => query.OrderByDescending(g => g.Moves.Count).ThenByDescending(g => g.CreatedAtUtc),
        GameHistorySort.FewestMoves => query.OrderBy(g => g.Moves.Count).ThenByDescending(g => g.CreatedAtUtc),
        _ => query.OrderByDescending(g => g.CreatedAtUtc),
    };

    private static string EscapeLike(string value) =>
        value.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_");

    public async Task<GameReview?> GetGameForReviewAsync(Guid gameId, CancellationToken ct = default)
    {
        var game = await db.Games
            .AsNoTracking()
            .Where(g => g.Id == gameId)
            .Select(g => new
            {
                g.Id,
                g.Result,
                g.WhitePlayerId,
                g.BlackPlayerId,
                WhiteName = g.WhitePlayer!.Username,
                BlackName = g.BlackPlayer!.Username,
                Moves = g.Moves
                    .OrderBy(m => m.Ply)
                    .Select(m => new GameReviewMove
                    {
                        FromX = m.FromX,
                        FromY = m.FromY,
                        ToX = m.ToX,
                        ToY = m.ToY,
                        PromotedTo = m.PromotionPieceCode,
                        San = m.San,
                    })
                    .ToList(),
            })
            .FirstOrDefaultAsync(ct);

        if (game is null)
            return null;

        return new GameReview
        {
            Id = game.Id,
            Result = game.Result,
            WhitePlayerId = game.WhitePlayerId,
            WhitePlayerName = game.WhiteName,
            BlackPlayerId = game.BlackPlayerId,
            BlackPlayerName = game.BlackName,
            Moves = game.Moves,
        };
    }

    public async Task AddGameAsync(NewGame game, CancellationToken ct = default)
    {
        db.Games.Add(new GameDao
        {
            Id = game.Id,
            CreatedAtUtc = game.CreatedAtUtc,
            WhitePlayerId = game.WhitePlayerId,
            BlackPlayerId = game.BlackPlayerId,
            InitialSeconds = game.InitialSeconds,
            IncrementSeconds = game.IncrementSeconds,
        });

        await db.SaveChangesAsync(ct);
    }

    public async Task AddMoveAsync(RecordedMove move, CancellationToken ct = default)
    {
        db.Moves.Add(new MoveDao
        {
            GameId = move.GameId,
            Ply = move.Ply,
            Team = move.Team,
            PieceCode = move.PieceCode,
            FromX = move.FromX,
            FromY = move.FromY,
            ToX = move.ToX,
            ToY = move.ToY,
            PromotionPieceCode = move.PromotionPieceCode,
            IsCastling = move.IsCastling,
            IsEnPassant = move.IsEnPassant,
            San = move.San,
            PlayedAtUtc = move.PlayedAtUtc,
        });

        await db.SaveChangesAsync(ct);
    }

    public async Task AssignPlayerAsync(Guid gameId, Team team, Guid playerId, CancellationToken ct = default)
    {
        var game = await db.Games.FindAsync([gameId], ct)
            ?? throw new InvalidOperationException($"Game {gameId} is missing from the database.");

        if (team == Team.White) game.WhitePlayerId = playerId;
        else game.BlackPlayerId = playerId;

        await db.SaveChangesAsync(ct);
    }

    public async Task SetStartingRatingsAsync(Guid gameId, int whiteEloBefore, int blackEloBefore, CancellationToken ct = default)
    {
        var game = await db.Games.FindAsync([gameId], ct)
            ?? throw new InvalidOperationException($"Game {gameId} is missing from the database.");

        game.WhiteEloBefore = whiteEloBefore;
        game.BlackEloBefore = blackEloBefore;

        await db.SaveChangesAsync(ct);
    }

    public async Task EndGameAsync(Guid gameId, GameResult result, DateTime endedAtUtc, int? whiteEloAfter = null, int? blackEloAfter = null, CancellationToken ct = default)
    {
        var game = await db.Games.FindAsync([gameId], ct)
            ?? throw new InvalidOperationException($"Game {gameId} is missing from the database.");

        game.Result = result;
        game.EndedAtUtc = endedAtUtc;
        game.WhiteEloAfter = whiteEloAfter;
        game.BlackEloAfter = blackEloAfter;

        await db.SaveChangesAsync(ct);
    }
}
