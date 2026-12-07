using Chess.Model.Chess.Game;

namespace Chess.Orchestrator.Matchmaking;

public record PlayerQueueEntry(Guid PlayerId, string ConnectionId, int Elo, TimeControl TimeControl, DateTime JoinedAtUtc);

public interface IMatchmakingQueue
{
    // Adds the player, or replaces their entry if they're already queued (e.g. from another tab).
    void Enqueue(PlayerQueueEntry entry);

    bool Dequeue(Guid playerId);

    // Only removes the entry if it still belongs to this connection, so closing an old tab
    // doesn't pull the player out of a queue they rejoined from a new one.
    bool Dequeue(Guid playerId, string connectionId);

    bool Contains(Guid playerId);

    IReadOnlyList<(PlayerQueueEntry A, PlayerQueueEntry B)> TakeMatches();
}
