/**
 * Crea/actualiza el torneo "El Piloto" (t3) en Firestore.
 *
 * Es idempotente: se puede volver a correr cada vez que se agregan datos
 * (nuevas series, carreras o datos de pilotos nuevos).
 *
 *   npx tsx scripts/torneo-el-piloto.ts
 *   npx tsx scripts/torneo-el-piloto.ts ./ruta/al/key.json
 */

import * as fs from 'fs'
import * as path from 'path'
import { fileURLToPath } from 'url'
import admin from 'firebase-admin'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(__dirname, '..')

const TORNEO_ID = 't3'

const PUNTAJES_TABLA = [
  { posicion: '1', puntos: 40 },
  { posicion: '2', puntos: 35 },
  { posicion: '3', puntos: 30 },
  { posicion: '4', puntos: 25 },
  { posicion: '5', puntos: 22 },
  { posicion: '6', puntos: 20 },
  { posicion: '7', puntos: 18 },
  { posicion: '8', puntos: 16 },
  { posicion: '9', puntos: 14 },
  { posicion: '10', puntos: 12 },
  { posicion: '11', puntos: 10 },
  { posicion: '12', puntos: 9 },
  { posicion: '13', puntos: 8 },
  { posicion: '14', puntos: 7 },
  { posicion: '15', puntos: 6 },
]

const PUNTAJES_ADICIONALES = `• 2 puntos por adelantamiento en pista (límite de 10 puntos por carrera)
• 1 punto por adelantamiento a rezagados (límite de 5 puntos por carrera)
• 2 puntos por pole position
• 1 punto por mantener la posición con respecto a la de largada
• 2 puntos por vuelta más rápida`

/**
 * Pilotos nuevos que todavía no están en la colección `pilotos`.
 * Por ahora solo con el nombre que figura en la planilla; apellido y equipo se completan después.
 */
const PILOTOS_NUEVOS: { id: string; nombre: string; apellido?: string; equipo?: string }[] = [
  { id: 'c47', nombre: 'Juan' },
  { id: 'c48', nombre: 'Mauro' },
  { id: 'c49', nombre: 'Emanuel' },
  { id: 'c50', nombre: 'Pedro' },
  { id: 'c51', nombre: 'Manuel' },
  { id: 'c52', nombre: 'Alan' },
  // Corrió como invitado en la Final 2026 (id inv-nicolas-barreiro); ahora tiene ficha propia.
  { id: 'c53', nombre: 'Nicolas', apellido: 'Barreiro' },
  // Otro Leandro, distinto de Leandro Quinteros (c14).
  { id: 'c54', nombre: 'Leandro' },
]

const c = (
  id: string,
  nombre: string,
  karting: number,
  vueltas: number,
  mejorTiempo: number,
  ordenLargada?: number
) => {
  const datos: Record<string, number> = { karting, vueltas, mejorTiempo }
  if (ordenLargada != null) datos.ordenLargada = ordenLargada
  return { id, nombre, datos }
}

// Fecha 1 (27-11-2026) — Serie de las 19:30. Orden = posición final.
// El kart 19 (fila 15 de la planilla, sin nombre) no se carga.
const FECHA1_SERIE_1930 = [
  c('c26', 'Manuel Cavallero', 16, 20, 36.124),
  c('c1', 'Martin Pena', 5, 20, 36.075),
  c('c33', 'Bruno Lo Faro', 8, 19, 37.549),
  c('c16', 'Sebastian Egozcue', 15, 19, 36.965),
  c('c27', 'Andres Soto', 6, 19, 38.859),
  c('c52', 'Alan', 17, 19, 38.28),
  c('c45', 'Ariel Matias Bonomi', 10, 18, 39.382),
  c('c20', 'Javier Boero', 3, 18, 40.801),
  c('c53', 'Nicolas Barreiro', 2, 18, 40.495),
  c('c7', 'Alejandro Lafuente', 9, 18, 37.625),
  c('c41', 'Facundo Fulco', 14, 18, 38.009),
  c('c25', 'Roberto Piombi', 11, 17, 42.056),
  c('c54', 'Leandro', 21, 16, 43.886),
  c('c12', 'Raul Palavecino', 1, 15, 44.068),
]

// Fecha 1 (27-11-2026) — Serie de las 20:00. Orden = posición final.
// El kart 21 (fila 16 de la planilla, sin nombre) no se carga.
const FECHA1_SERIE_20 = [
  c('c28', 'Lucas Lo Faro', 5, 20, 36.425),
  c('c2', 'Ezequiel Garcia', 6, 20, 36.885),
  c('c6', 'Federico Di Paola', 11, 20, 37.451),
  c('c10', 'Ezequiel Barany', 8, 20, 37.683),
  c('c5', 'Matias Amado', 17, 19, 38.649),
  c('c47', 'Juan', 16, 19, 38.051),
  c('c3', 'Diego Fernandez', 3, 18, 40.526),
  c('c4', 'Ezequiel Salvemini', 9, 18, 37.352),
  c('c30', 'Mauro Martini', 1, 18, 41.806),
  c('c22', 'German Panunzio', 2, 17, 39.68),
  c('c48', 'Mauro', 4, 16, 38.713),
  c('c49', 'Emanuel', 15, 14, 51.167),
  c('c50', 'Pedro', 14, 12, 40.23),
  c('c51', 'Manuel', 10, 11, 58.513),
  c('c14', 'Leandro Quinteros', 18, 5, 41.503),
]

const TORNEO = {
  nombre: 'El Piloto',
  estado: 'en_progreso',
  reglas: [] as string[],
  puntajesTabla: PUNTAJES_TABLA,
  puntajesAdicionales: PUNTAJES_ADICIONALES,
  resultados: [] as unknown[],
}

const CARRERAS: { id: string; data: Record<string, unknown> }[] = [
  {
    id: '1',
    data: {
      nombre: 'Fecha 1',
      fecha: '2026-11-27',
      series: [
        { nombre: 'Serie 1', horario: '19:30' },
        { nombre: 'Serie 2', horario: '20:00' },
      ],
      corredoresPorSerie: { '19:30': FECHA1_SERIE_1930, '20:00': FECHA1_SERIE_20 },
      corredores: [],
    },
  },
]

async function main() {
  const keyPath =
    process.env.GOOGLE_APPLICATION_CREDENTIALS ??
    process.argv[2] ??
    path.join(rootDir, 'firebase-service-account.json')
  if (!fs.existsSync(keyPath)) {
    console.error('No se encontró firebase-service-account.json.')
    process.exit(1)
  }
  const serviceAccount = JSON.parse(fs.readFileSync(keyPath, 'utf-8'))
  if (!admin.apps.length) {
    admin.initializeApp({ credential: admin.credential.cert(serviceAccount) })
  }
  const db = admin.firestore()

  for (const p of PILOTOS_NUEVOS) {
    const ref = db.collection('pilotos').doc(p.id)
    const snap = await ref.get()
    const existente = snap.data()
    if (snap.exists && existente?.nombre !== p.nombre) {
      // No pisar un piloto distinto que ya use este id.
      throw new Error(`El id ${p.id} ya es de ${existente?.nombre} ${existente?.apellido ?? ''}`)
    }
    const data: Record<string, unknown> = { nombre: p.nombre }
    if (p.apellido) data.apellido = p.apellido
    if (p.equipo) data.equipo = p.equipo
    await ref.set(data, { merge: true })
    console.log(`  Piloto ${p.id}: ${p.nombre} ${p.apellido ?? ''}`)
  }

  const torneoRef = db.collection('torneos').doc(TORNEO_ID)
  const torneoSnap = await torneoRef.get()
  if (torneoSnap.exists && torneoSnap.data()?.nombre !== TORNEO.nombre) {
    throw new Error(`El id ${TORNEO_ID} ya es el torneo "${torneoSnap.data()?.nombre}"`)
  }
  await torneoRef.set(TORNEO, { merge: true })
  console.log(`  Torneo ${TORNEO_ID}: ${TORNEO.nombre}`)

  for (const carrera of CARRERAS) {
    // set sin merge: la carrera queda exactamente como está definida acá.
    await torneoRef.collection('carreras').doc(carrera.id).set(carrera.data)
    console.log(`  Carrera ${TORNEO_ID}/${carrera.id}: ${carrera.data.nombre}`)
  }

  console.log('Listo.')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
