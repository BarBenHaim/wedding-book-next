// GET /api/print-download/<id>/<name>.pdf
//
// The same link with a file name at its end, for a printer's system that reads
// the type from the address. The name is only for show: the id is the key.

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export { GET } from '../route'
