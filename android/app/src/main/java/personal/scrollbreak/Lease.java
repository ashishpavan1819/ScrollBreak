package personal.scrollbreak;

/** A deadline already granted by the sync service, using Android elapsed time. */
final class Lease {
    final long until;
    final boolean allowed;
    final String label;
    final boolean stopped;

    Lease(long until, boolean allowed, String label) {
        this(until,allowed,label,false);
    }

    Lease(long until, boolean allowed, String label, boolean stopped) {
        this.stopped=stopped;
        this.until=until;
        this.allowed=allowed;
        this.label=label;
    }

    // While a renewal is due or in flight, wake at expiry to remove the timer.
    long nextCheckDelay(long now,long renewAt) {
        long next=renewAt>now ? Math.min(until,renewAt) : until;
        return Math.max(1,next-now);
    }
}
