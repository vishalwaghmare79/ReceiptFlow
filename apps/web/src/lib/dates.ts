const dateAndTime = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" });

export const formatDateTime = (iso: string) => dateAndTime.format(new Date(iso));
