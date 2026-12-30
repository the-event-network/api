export function eventDetailKey(id: string): string {
  return `events:detail:${id}`;
}

export function eventListKey(descriptor: unknown): string {
  return `events:list:${JSON.stringify(descriptor)}`;
}
