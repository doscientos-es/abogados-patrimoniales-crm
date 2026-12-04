import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { InstanciaJudicial } from '../application/judicial-instances'
import { CaseJudicialBlock } from './case-judicial-block'

const first = {
  id: 'primera',
  expedienteId: 'expediente',
  juzgadoId: null,
  fase: 'Primera instancia',
  referenciaProcedimiento: 'Ordinario 1/2026',
  nig: '001',
  vigente: true,
  creadaEn: '2026-12-01',
} satisfies InstanciaJudicial
const appeal = { ...first, id: 'apelacion', fase: 'Apelación', vigente: false }

function setup(onRemove = vi.fn().mockResolvedValue(undefined)) {
  const onSave = vi.fn()
  const onMakeCurrent = vi.fn().mockResolvedValue(undefined)
  render(
    <CaseJudicialBlock
      expedienteId={first.expedienteId}
      instancias={[first, appeal]}
      juzgados={[]}
      pending={false}
      onSave={onSave}
      onRemove={onRemove}
      onMakeCurrent={onMakeCurrent}
    />,
  )
  return { onSave, onRemove, onMakeCurrent }
}

afterEach(cleanup)

describe('Instancias judiciales', () => {
  it('marca la instancia actual sin reenviar otros campos', () => {
    const { onSave, onMakeCurrent } = setup()
    fireEvent.click(screen.getByRole('button', { name: 'Marcar como actual' }))
    expect(onMakeCurrent).toHaveBeenCalledWith(appeal.id)
    expect(onSave).not.toHaveBeenCalled()
  })

  it('pide sustituta y conserva la selección si el servidor no permite retirar', async () => {
    const onRemove = vi
      .fn()
      .mockRejectedValueOnce(new Error('El expediente ha cambiado.'))
      .mockResolvedValueOnce(undefined)
    setup(onRemove)
    const current = screen.getByText('Primera instancia').closest('li')
    if (!current) throw new Error('No se muestra la instancia actual')
    fireEvent.click(within(current).getByRole('button', { name: 'Quitar instancia' }))
    const dialog = screen.getByRole('dialog', { name: /Quitar la instancia/ })
    const remove = within(dialog).getByRole('button', { name: 'Quitar instancia' })
    expect((remove as HTMLButtonElement).disabled).toBe(true)
    const replacement = within(dialog).getByRole('combobox', { name: 'Nueva instancia actual' })
    fireEvent.change(replacement, { target: { value: appeal.id } })
    fireEvent.click(remove)
    await waitFor(() => expect(onRemove).toHaveBeenCalledTimes(1))
    expect((replacement as HTMLSelectElement).value).toBe(appeal.id)
    fireEvent.click(remove)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(onRemove).toHaveBeenLastCalledWith({
      expedienteId: first.expedienteId,
      instanciaId: first.id,
      reemplazoId: appeal.id,
    })
  })
})
