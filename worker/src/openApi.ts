/** OpenAPI 3.1. All fields are present, including explicit nulls for missing readings. */
type Schema = Record<string, unknown>
const str = { type: 'string' }
const num = { type: 'number' }
const time = { ...str, format: 'date-time' }
const mm = { type: ['number', 'null'], minimum: 0, description: 'Millimetres. Missing is null, never an assumed zero.' }
const optionalNumber = { type: ['number', 'null'] }
const status = { type: 'string', enum: ['ok', 'no-coverage', 'unavailable'] }
const object = (properties: Schema) => ({ type: 'object', properties, required: Object.keys(properties) })
const nullable = (schema: Schema) => ({ anyOf: [schema, { type: 'null' }] })
const ref = (name: string) => ({ $ref: '#/components/schemas/' + name })
const station = { station: str, distanceKm: { ...num, minimum: 0, maximum: 15 } }
const base = {
  version: { const: '1' }, location: object({ latitude: num, longitude: num }), generatedAt: time,
  rainfall: ref('Rainfall'),
}
const schemas = {
  Error: object({ error: { const: true }, reason: str }),
  Rainfall: object({
    status: object({ ims: status, cabri: status }),
    ims: nullable(object({ ...station, observedAt: time, hourMm: mm, last24hMm: { ...num, minimum: 0 }, last72hMm: mm })),
    cabri: nullable(object({ ...station, date: { ...str, format: 'date' }, dayMm: mm, trace: { type: 'boolean' },
      monthMm: mm, seasonMm: mm, url: { ...str, format: 'uri' } })),
  }),
  Step: object({ at: time, temperatureC: optionalNumber, humidityPct: optionalNumber, windKmh: optionalNumber }),
  Point: object({ id: str, source: { enum: ['city', 'inca'] }, distanceKm: num, elevationM: optionalNumber,
    steps: { type: 'array', items: ref('Step') } }),
  RainResponse: object(base),
  WeatherResponse: object({ ...base,
    forecast: nullable(object({ fetchedAt: time, points: { type: 'array', items: ref('Point') } })),
    anomaly: nullable(object({ observedAt: time, stationCount: { type: 'integer' }, anomalyC: {
      ...num, description: 'Weighted forecast minus observed residual in °C, not an air temperature.',
    } })),
  }),
}

const coordinate = (name: string, limit: number, example: number) => ({
  name, in: 'query', required: true, example, description: 'Decimal degrees, up to 8 fractional digits. Rounded to 4.',
  schema: { ...num, minimum: -limit, maximum: limit },
})
const response = (description: string, schema = 'Error') => ({
  description, content: { 'application/json': { schema: ref(schema) } },
})
const read = (operationId: string, summary: string, schema: string) => ({
  get: {
    operationId, summary,
    parameters: [coordinate('latitude', 90, 32.3465), coordinate('longitude', 180, 35.5325)],
    responses: {
      200: response('Inspect each source status for partial data and geographic coverage.', schema),
      400: response('Invalid, unexpected or duplicate parameters'),
      403: response('Browser origin not enabled'), 405: response('GET only'),
      429: { ...response('Rate limited'), headers: { 'Retry-After': { schema: { type: 'integer' }, description: 'Seconds' } } },
      503: response('Service unavailable'),
    },
  },
})

export const openApi = {
  openapi: '3.1.0',
  info: {
    title: 'Shamayim weather', version: '1.0.0',
    description: 'Preliminary Israel Meteorological Service (IMS) measurements and Cabri daily reports. '
      + 'Each source selects its nearest reporting station within 15 km. Never sum rolling and calendar totals. '
      + 'Date-times are UTC. Cabri dates are Israel dates. Credit IMS and Cabri when displaying their data.',
  },
  servers: [{ url: '/' }],
  paths: {
    '/v1/rainfall': read('getRainfall', 'Observed precipitation by station', 'RainResponse'),
    '/v1/weather': read('getWeather', 'Rainfall, IMS forecast steps in the next 24 h and local temperature anomaly', 'WeatherResponse'),
  },
  components: { schemas },
}
