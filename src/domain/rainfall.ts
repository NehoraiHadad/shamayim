/**
 * Shared station report contract for the Worker and app. Cabri includes both
 * volunteers and some IMS measurements. The calendar totals are not additive with
 * the rolling amounts, even at the same point.
 */
export interface Measurement {
  station: string
  distanceKm: number
}

export interface ImsRain extends Measurement {
  observedAt: string
  hourMm: number | null
  last24hMm: number
  last72hMm: number | null
}

export interface CabriRain extends Measurement {
  date: string
  dayMm: number | null
  trace: boolean
  monthMm: number | null
  seasonMm: number | null
  url: string
}

export type RainStatus = 'ok' | 'unavailable' | 'no-coverage'
export interface RainReport {
  ims: ImsRain | null
  cabri: CabriRain | null
  status: { ims: RainStatus; cabri: RainStatus }
}
