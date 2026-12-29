type ExactDuration = Partial<
    Pick<
        Temporal.Duration,
        | "years"
        | "months"
        | "weeks"
        | "days"
        | "hours"
        | "minutes"
        | "seconds"
        | "milliseconds"
    >
>;

export function toInstant(date: Date): Temporal.Instant {
    return Temporal.Instant.fromEpochMilliseconds(date.getTime());
}

export function toDate(instant: Temporal.Instant): Date {
    return new Date(instant.epochMilliseconds);
}

export function addExact(date: Date, duration: ExactDuration): Date {
    return toDate(toInstant(date).add(duration));
}