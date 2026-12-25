const dateAndTime = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" });

// A date without a time is the same day everywhere, so it is not moved to the local time zone.
const dateOnly = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "UTC" });

export const formatDate = (iso: string) => dateOnly.format(new Date(iso));
export const formatDateTime = (iso: string) => dateAndTime.format(new Date(iso));
