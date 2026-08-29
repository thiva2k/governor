/** A timestamp, its corresponding calendar date, and the zone used to derive it. */
export interface TimeContext {
  readonly instant: string;
  readonly localDate: string;
  readonly zone: string;
}
