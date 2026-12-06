const dateFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });

export const formatDate = (date: string) => dateFormat.format(new Date(`${date}T00:00:00Z`));
