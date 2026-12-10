// tests/navIdiomas.test.ts — a navegação (manobras, voz, avisos de zona) segue o idioma do app.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setIdiomaAtual } from '../src/lib/idioma'
import { buildInstruction, instructionText, spokenDistance, formatDistance, formatDuration, VoiceGuide } from '../src/lib/navigation/instructions'

const direita = { name: 'Main St', maneuver: { type: 'turn', modifier: 'right' } }
const rotatoria = { name: 'R101', maneuver: { type: 'roundabout', exit: 2 } }

test('inglês: manobras, distâncias e voz', () => {
  setIdiomaAtual('en')
  assert.equal(buildInstruction(direita), 'Turn right onto Main St')
  assert.equal(buildInstruction(rotatoria), 'At the roundabout, take exit 2 towards R101')
  assert.equal(buildInstruction({ maneuver: { type: 'arrive' } }), 'You have arrived at your destination')
  // texto do servidor (pedido em inglês) é usado como vem
  assert.equal(instructionText({ ...direita, maneuver: { ...direita.maneuver, instruction: 'Turn right onto Main Street.' } }), 'Turn right onto Main Street')
  assert.equal(spokenDistance(320), '300 metres'); assert.equal(spokenDistance(1000), '1 kilometre'); assert.equal(spokenDistance(1500), '1.5 kilometres')
  assert.equal(formatDistance(1234), '1.2 km'); assert.equal(formatDuration(3900), '1 hr 05 min')
  const steps = [
    { distance: 600, name: 'East Rd', maneuver: { type: 'depart' } },
    { distance: 400, name: 'North Rd', maneuver: { type: 'turn', modifier: 'left' } },
    { distance: 0, name: '', maneuver: { type: 'arrive' } },
  ]
  const v = new VoiceGuide()
  assert.equal(v.next(steps, 1, 2500, 12), 'Head along East Rd for 2.5 kilometres')
  assert.equal(v.next(steps, 1, 190, 12), 'In 200 metres, turn left onto North Rd')
})

test('espanhol: manobras e voz', () => {
  setIdiomaAtual('es')
  assert.equal(buildInstruction(direita), 'Gira a la derecha hacia Main St')
  assert.equal(buildInstruction(rotatoria), 'En la rotonda, toma la 2.ª salida hacia R101')
  assert.equal(spokenDistance(1500), '1,5 kilómetros')
  const v = new VoiceGuide()
  const steps = [{ distance: 600, name: 'Calle A', maneuver: { type: 'depart' } }, { distance: 300, name: 'Calle B', maneuver: { type: 'turn', modifier: 'left' } }]
  v.next(steps, 1, 2500, 12)
  assert.equal(v.next(steps, 1, 190, 12), 'En 200 metros, gira a la izquierda hacia Calle B')
})

test('sem tradução do servidor (bengali, iorubá): usa o nosso texto mesmo que venha em inglês', () => {
  setIdiomaAtual('bn')
  assert.equal(instructionText({ ...direita, maneuver: { ...direita.maneuver, instruction: 'Turn right onto Main St' } }), 'Main St-এ ডানে ঘুরুন')
  setIdiomaAtual('yo')
  assert.equal(spokenDistance(320), 'mítà 300')
})

test('português continua igual', () => {
  setIdiomaAtual('pt')
  assert.equal(buildInstruction(direita), 'Vire à direita na Main St')
  assert.equal(instructionText({ ...direita, maneuver: { ...direita.maneuver, instruction: 'Turn right onto Main St' } }), 'Vire à direita na Main St')
  assert.equal(spokenDistance(1500), '1,5 quilômetros')
})
