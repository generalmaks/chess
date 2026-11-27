using Chess.Model.Chess.Game;

namespace Matchmaking.Service.Matchmaking;

public record PlayerQueueEntry(Guid PlayerId, string ConnectionId, int Elo, TimeControl TimeControl, DateTime JoinedAtUtc);