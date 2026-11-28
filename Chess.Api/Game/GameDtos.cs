using Chess.Model.Chess.Game;
using Chess.Model.Chess.Pieces.Chess;

namespace Chess.Api.Game;

public record CreateGameResponse(string GameId, string Team);

public record JoinGameResponse(
    string Team,
    GameStateDto State,
    bool OpponentJoined,
    MoveHistoryEntryDto[] Moves,
    string? WhitePlayerName,
    string? BlackPlayerName);

public record MoveRequest(int FromX, int FromY, int ToX, int ToY, char? Promotion);

public record MoveHistoryEntryDto(int FromX, int FromY, int ToX, int ToY, char? PromotedTo, string San);

public record SquareDto(int X, int Y);

public record PagedResultDto<T>(IReadOnlyList<T> Items, int Page, int PageSize, int TotalCount, int TotalPages);

public record GameHistoryEntryDto(
    string GameId,
    DateTime CreatedAtUtc,
    DateTime? EndedAtUtc,
    string Result,
    string PlayerColor,
    string Outcome,
    string? OpponentName,
    int? PlayerEloBefore,
    int? PlayerEloAfter,
    int MoveCount,
    int? OpponentEloBefore,
    // Null for untimed games.
    int? InitialSeconds,
    int? IncrementSeconds,
    string Speed);

// Query string of GET /games/history. Enum values bind case-insensitively; an unknown one is a 400.
public record GameHistoryQuery
{
    public GameSpeed? Speed { get; init; }
    public Team? Color { get; init; }
    public GameOutcome? Outcome { get; init; }
    public int? MinElo { get; init; }
    public int? MaxElo { get; init; }
    public string? Opponent { get; init; }
    public GameHistorySort? Sort { get; init; }
}

public record GameReviewDto(
    string GameId,
    string Result,
    string? PlayerColor,
    string? WhitePlayerName,
    string? BlackPlayerName,
    MoveHistoryEntryDto[] Moves);

public record GameStateDto(
    string?[][] Board,
    string CurrentTurn,
    string Result,
    double? WhiteTimeRemainingSeconds,
    double? BlackTimeRemainingSeconds,
    MoveHistoryEntryDto? LastMove);
