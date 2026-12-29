import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Row = {
  note_id: string
  version: number
  case_id: string
  title: string
  content: string
  source_document_id: string | null
  created_by: string
  created_at: string
  changed_by: string
  changed_at: string
}

const db = vi.hoisted(() => ({
  versions: [] as unknown[],
  documents: [] as unknown[],
  readError: null as unknown,
  saveError: null as unknown,
  /** Simula que se guarda pero se pierde la respuesta. */
  loseResponse: false,
  rpc: vi.fn(),
}))
const openCaseDocument = vi.hoisted(() => vi.fn())
const caseDocumentUrl = vi.hoisted(() => vi.fn())

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('@/features/expedientes/infrastructure/case-document-files', () => ({
  openCaseDocument,
  caseDocumentUrl,
}))
vi.mock('@/shared/infrastructure/supabase', () => {
  const rows = (table: string) => {
    if (table === 'crm_case_documents') return db.documents as Array<Record<string, unknown>>
    const versions = db.versions as Array<Record<string, unknown>>
    if (table === 'crm_marginal_note_versions')
      return [...versions].sort((a, b) => Number(b['version']) - Number(a['version']))
    return versions.filter(
      (row) =>
        !versions.some(
          (other) =>
            other['note_id'] === row['note_id'] &&
            Number(other['version']) > Number(row['version']),
        ),
    )
  }
  return {
    getSupabaseBrowserClient: () => ({
      rpc: db.rpc,
      from: (table: string) => {
        const filters: Array<[string, unknown]> = []
        const query = {
          select: () => query,
          order: () => query,
          eq: (column: string, value: unknown) => {
            filters.push([column, value])
            return query
          },
          then: (resolve: (value: unknown) => unknown) =>
            Promise.resolve(
              db.readError
                ? { data: null, error: db.readError }
                : {
                    data: rows(table).filter((row) =>
                      filters.every(([column, value]) => row[column] === value),
                    ),
                    error: null,
                  },
            ).then(resolve),
        }
        return query
      },
    }),
  }
})

import { CaseMarginalNotes } from './case-marginal-notes'

const row = (values: Partial<Row> = {}): Row => ({
  note_id: 'note-1',
  version: 1,
  case_id: 'case-1',
  title: 'Plazo ficticio',
  content: 'Revisar la cláusula cuarta.',
  source_document_id: null,
  created_by: 'user-1',
  created_at: '2026-12-01T10:00:00Z',
  changed_by: 'user-1',
  changed_at: '2026-12-01T10:00:00Z',
  ...values,
})

type SaveArgs = {
  p_case_id: string
  p_note_id: string
  p_expected_version: number
  p_title: string
  p_content: string
  p_source_document_id: string | null
}

beforeEach(() => {
  db.versions = []
  db.documents = []
  db.readError = null
  db.saveError = null
  db.loseResponse = false
  caseDocumentUrl.mockReset().mockResolvedValue('https://archivos.test/firmado')
  openCaseDocument.mockReset().mockResolvedValue(undefined)
  db.rpc.mockReset().mockImplementation(async (_name: string, args: SaveArgs) => {
    if (db.saveError) return { data: null, error: db.saveError }
    const versions = db.versions as Row[]
    const first = versions.find((item) => item.note_id === args.p_note_id)
    versions.push(
      row({
        note_id: args.p_note_id,
        version: args.p_expected_version + 1,
        title: args.p_title,
        content: args.p_content,
        source_document_id: args.p_source_document_id,
        created_by: first?.created_by ?? 'user-1',
      }),
    )
    return db.loseResponse
      ? { data: null, error: { message: 'TypeError: Failed to fetch', code: '' } }
      : { data: {}, error: null }
  })
})
afterEach(cleanup)

function renderNotes(props: { userId?: string; role?: string } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <CaseMarginalNotes
        firmId="firm-1"
        expedienteId="case-1"
        expedienteReferencia="EXP-FICTICIO"
        currentUserId={props.userId ?? 'user-1'}
        memberRole={props.role ?? 'paralegal'}
        miembros={[
          { id: 'user-1', nombre: 'Ana Ficticia' },
          { id: 'user-2', nombre: 'Luis Ficticio' },
        ]}
        documentos={[{ id: 'doc-1', nombre: 'Contrato ficticio.pdf' }]}
      />
    </QueryClientProvider>,
  )
}

async function openSheet() {
  fireEvent.click(screen.getByRole('button', { name: 'Ver hoja' }))
  return within(await screen.findByRole('dialog'))
}

const write = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
const card = () => screen.getByText(/^Notas marginales \(\d+\)$/)

describe('CaseMarginalNotes', () => {
  it('muestra el contador y todas las notas solo de este expediente', async () => {
    db.versions = [
      row(),
      row({ note_id: 'note-2', title: 'Segunda ficticia', created_by: 'user-2' }),
      row({ note_id: 'note-3', case_id: 'case-2', title: 'De otro expediente' }),
    ]
    renderNotes()
    expect(await screen.findByText('Notas marginales (2)')).toBeTruthy()
    const sheet = await openSheet()
    expect(sheet.getAllByRole('article')).toHaveLength(2)
    expect(
      sheet.getByText('Revisar la cláusula cuarta.', {
        selector: '[aria-label="Plazo ficticio"] p',
      }),
    ).toBeTruthy()
    expect(sheet.getByText(/Luis Ficticio/)).toBeTruthy()
    expect(sheet.queryByText('De otro expediente')).toBeNull()
  })

  it('muestra la hoja vacía y añade la primera nota', async () => {
    renderNotes()
    expect(await screen.findByText('Notas marginales (0)')).toBeTruthy()
    const sheet = await openSheet()
    expect(sheet.getByText('Este expediente todavía no tiene notas marginales.')).toBeTruthy()
    fireEvent.click(sheet.getByRole('button', { name: 'Añadir nota' }))
    write('Título', '  Nota nueva ')
    write('Contenido', 'Texto ficticio')
    write('Documento de origen (opcional)', 'doc-1')
    fireEvent.click(sheet.getByRole('button', { name: 'Guardar nota' }))
    expect(await sheet.findByRole('article', { name: 'Nota nueva' })).toBeTruthy()
    expect(db.rpc).toHaveBeenCalledWith(
      'crm_save_marginal_note',
      expect.objectContaining({
        p_case_id: 'case-1',
        p_expected_version: 0,
        p_title: 'Nota nueva',
        p_content: 'Texto ficticio',
        p_source_document_id: 'doc-1',
      }),
    )
    expect(card().textContent).toBe('Notas marginales (1)')
  })

  it('editar no sube el contador y conserva la versión anterior en el historial', async () => {
    db.versions = [row()]
    renderNotes()
    await screen.findByText('Notas marginales (1)')
    const sheet = await openSheet()
    expect(sheet.queryByRole('button', { name: 'Ver historial' })).toBeNull()
    fireEvent.click(sheet.getByRole('button', { name: 'Editar' }))
    write('Contenido', 'Contenido corregido')
    fireEvent.click(sheet.getByRole('button', { name: 'Guardar nota' }))
    fireEvent.click(await sheet.findByRole('button', { name: 'Ver historial' }))
    const history = await sheet.findByRole('list', {
      name: 'Versiones anteriores de Plazo ficticio',
    })
    expect(within(history).getAllByRole('listitem')).toHaveLength(1)
    expect(within(history).getByText('Revisar la cláusula cuarta.')).toBeTruthy()
    expect(sheet.getByText('Contenido corregido')).toBeTruthy()
    expect(card().textContent).toBe('Notas marginales (1)')
  })

  it.each([
    ['paralegal', 0],
    ['lawyer', 0],
    ['admin', 1],
    ['owner', 1],
  ])('con el rol %s ofrece editar %i notas ajenas', async (role, editable) => {
    db.versions = [row({ created_by: 'user-2' })]
    renderNotes({ role })
    await screen.findByText('Notas marginales (1)')
    const sheet = await openSheet()
    expect(sheet.queryAllByRole('button', { name: 'Editar' })).toHaveLength(editable)
  })

  it('conserva el texto si falla el guardado, incluso al cerrar la hoja, y reintenta la misma nota', async () => {
    renderNotes()
    await screen.findByText('Notas marginales (0)')
    let sheet = await openSheet()
    fireEvent.click(sheet.getByRole('button', { name: 'Añadir nota' }))
    write('Título', 'Nota nueva')
    write('Contenido', 'No me pierdas')
    db.saveError = { message: 'TypeError: Failed to fetch', code: '' }
    fireEvent.click(sheet.getByRole('button', { name: 'Guardar nota' }))
    expect((await sheet.findByRole('alert')).textContent).toMatch(/conexión.*Tu texto sigue aquí/)
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByText('Tienes una nota sin guardar en la hoja.')).toBeTruthy()
    sheet = await openSheet()
    expect(sheet.getByDisplayValue('No me pierdas')).toBeTruthy()
    db.saveError = null
    fireEvent.click(sheet.getByRole('button', { name: 'Guardar nota' }))
    expect(await sheet.findByRole('article', { name: 'Nota nueva' })).toBeTruthy()
    const ids = db.rpc.mock.calls.map(([, args]) => (args as SaveArgs).p_note_id)
    expect(ids[0]).toBe(ids[1])
  })

  it('al escribir solo se ve el formulario, y no se queda abierto si se cierra sin cambios', async () => {
    db.versions = [row()]
    renderNotes()
    await screen.findByText('Notas marginales (1)')
    for (const action of ['Añadir nota', 'Editar']) {
      const sheet = await openSheet()
      fireEvent.click(sheet.getByRole('button', { name: action }))
      expect(sheet.getByRole('form')).toBeTruthy()
      expect(sheet.queryByRole('article')).toBeNull()
      fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      expect(screen.queryByText('Tienes una nota sin guardar en la hoja.')).toBeNull()
    }
    const sheet = await openSheet()
    expect(sheet.queryByRole('form')).toBeNull()
    expect(sheet.getByRole('button', { name: 'Añadir nota' })).toBeTruthy()
  })

  it('no duplica la nota si se guardó pero se perdió la respuesta', async () => {
    renderNotes()
    await screen.findByText('Notas marginales (0)')
    const sheet = await openSheet()
    fireEvent.click(sheet.getByRole('button', { name: 'Añadir nota' }))
    write('Título', 'Nota nueva')
    write('Contenido', 'Una sola vez')
    db.loseResponse = true
    fireEvent.click(sheet.getByRole('button', { name: 'Guardar nota' }))
    expect(await screen.findByText('Notas marginales (1)')).toBeTruthy()
    fireEvent.click(sheet.getByRole('button', { name: 'Guardar nota' }))
    expect(await sheet.findByRole('article', { name: 'Nota nueva' })).toBeTruthy()
    expect(db.versions).toHaveLength(1)
  })

  it('avisa si otra persona cambió la nota y no pisa su versión sin confirmarlo', async () => {
    db.versions = [row()]
    renderNotes()
    await screen.findByText('Notas marginales (1)')
    const sheet = await openSheet()
    fireEvent.click(sheet.getByRole('button', { name: 'Editar' }))
    write('Contenido', 'Mi cambio')
    db.versions = [...db.versions, row({ version: 2, content: 'Cambio ajeno' })]
    db.saveError = { message: 'La nota ha cambiado.', code: '40001' }
    fireEvent.click(sheet.getByRole('button', { name: 'Guardar nota' }))
    expect(await sheet.findByText('Cambio ajeno')).toBeTruthy()
    expect(sheet.getByDisplayValue('Mi cambio')).toBeTruthy()
    db.saveError = null
    fireEvent.click(sheet.getByRole('button', { name: 'Guardar mi versión' }))
    await waitFor(() => expect(sheet.queryByRole('form')).toBeNull())
    expect(db.rpc).toHaveBeenLastCalledWith(
      'crm_save_marginal_note',
      expect.objectContaining({ p_expected_version: 2, p_content: 'Mi cambio' }),
    )
  })

  it('al abrir la hoja recoge las notas añadidas desde ChatGPT', async () => {
    renderNotes()
    await screen.findByText('Notas marginales (0)')
    db.versions = [row({ title: 'Desde ChatGPT' })]
    const sheet = await openSheet()
    expect(await sheet.findByRole('article', { name: 'Desde ChatGPT' })).toBeTruthy()
    expect(card().textContent).toBe('Notas marginales (1)')
  })

  it('previsualiza el documento de origen e indica cuando no está disponible', async () => {
    db.documents = [
      {
        id: 'doc-1',
        firm_id: 'firm-1',
        case_id: 'case-1',
        original_name: 'Contrato ficticio.pdf',
        storage_path: 'ruta/contrato.pdf',
        mime_type: 'application/pdf',
      },
    ]
    db.versions = [
      row({ source_document_id: 'doc-1' }),
      row({ note_id: 'note-2', title: 'Otra', source_document_id: 'doc-x' }),
    ]
    renderNotes()
    await screen.findByText('Notas marginales (2)')
    const sheet = await openSheet()
    expect(sheet.getByText('Documento de origen no disponible.')).toBeTruthy()
    fireEvent.click(
      await sheet.findByRole('button', { name: 'Ver documento Contrato ficticio.pdf' }),
    )
    const frame = await screen.findByTitle('Contrato ficticio.pdf')
    expect(frame.tagName).toBe('IFRAME')
    expect(frame.getAttribute('src')).toBe('https://archivos.test/firmado')
    fireEvent.click(screen.getByRole('button', { name: 'Abrir en otra pestaña' }))
    expect(openCaseDocument).toHaveBeenCalledWith({ storagePath: 'ruta/contrato.pdf' })
  })

  it.each([
    ['image/jpeg', 'imagen'],
    ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'aviso'],
  ])('para %s muestra %s', async (mimeType, expected) => {
    db.documents = [
      {
        id: 'doc-1',
        firm_id: 'firm-1',
        case_id: 'case-1',
        original_name: 'Archivo ficticio',
        storage_path: 'ruta/archivo',
        mime_type: mimeType,
      },
    ]
    db.versions = [row({ source_document_id: 'doc-1' })]
    renderNotes()
    await screen.findByText('Notas marginales (1)')
    const sheet = await openSheet()
    fireEvent.click(await sheet.findByRole('button', { name: 'Ver documento Archivo ficticio' }))
    if (expected === 'aviso') {
      expect(await screen.findByText(/no se puede ver aquí/)).toBeTruthy()
      expect(caseDocumentUrl).not.toHaveBeenCalled()
      return
    }
    const image = await screen.findByRole('img', { name: 'Archivo ficticio' })
    fireEvent.error(image)
    expect((await screen.findByRole('alert')).textContent).toMatch(/No se pudo cargar/)
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByRole('img', { name: 'Archivo ficticio' })).toBeTruthy()
  })

  it('si falla la lectura avisa, no enseña un cero falso y permite reintentar', async () => {
    db.readError = { message: 'fallo' }
    renderNotes()
    expect((await screen.findByRole('alert')).textContent).toMatch(/No se pudieron cargar/)
    expect(screen.queryByText(/\(0\)/)).toBeNull()
    db.readError = null
    db.versions = [row()]
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByText('Notas marginales (1)')).toBeTruthy()
  })
})
