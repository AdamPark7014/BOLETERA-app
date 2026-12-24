'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Field } from '@boletera/ui';
import { EventPicker, type EventPickerRow } from '@/components/EventPicker';
import { PosShell } from '@/components/PosShell';
import { PaginaV5 } from '@/components/v5/PaginaV5';
import { apiJson, getTaquillaToken } from '@/lib/auth';
import { digitPressed, type Hotkey } from '@/lib/hotkeys';

export default function EventosTaquillaPage() {
  const router = useRouter();
  const [events, setEvents] = useState<EventPickerRow[]>([]);
  const [filter, setFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const filterRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!getTaquillaToken()) router.replace('/login');
  }, [router]);

  useEffect(() => {
    apiJson<EventPickerRow[]>('/taquilla/events')
      .then((data) => setEvents(Array.isArray(data) ? data : []))
      .catch(() => setEvents([]))
      .finally(() => setLoading(false));
  }, []);

  const filtered = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    if (!needle) return events;
    return events.filter(
      (e) =>
        e.title.toLowerCase().includes(needle) ||
        (e.venue?.name ?? '').toLowerCase().includes(needle)
    );
  }, [events, filter]);

  function openVenta(eventId: string) {
    router.push(`/venta?eventId=${encodeURIComponent(eventId)}`);
  }

  const hotkeys: Hotkey[] = [
    {
      keys: '1-9',
      label: 'Vender evento',
      whileTyping: true,
      match: (e) => digitPressed(e) != null,
      run: (e) => {
        const n = digitPressed(e);
        const row = n ? filtered[n - 1] : undefined;
        if (row) openVenta(row.id);
      },
    },
    {
      keys: 'F2',
      label: 'Buscar',
      whileTyping: true,
      run: () => filterRef.current?.focus(),
    },
    {
      keys: 'Esc',
      label: 'Volver',
      whileTyping: true,
      match: (e) => e.key === 'Escape',
      run: () => router.push('/'),
    },
  ];

  return (
    <PosShell
      title="Elige función"
      backHref="/"
      size="wide"
      hotkeys={hotkeys}
      escapeGoesBack={false}
      variant="v5"
    >
      <PaginaV5
        titulo="Elige función"
        ancha
        aparte={
          <Field
            ref={filterRef}
            kind="search"
            label="Buscar función"
            placeholder="Nombre o recinto"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        }
      >
        {/* El título y el buscador viven en el encabezado de la pantalla: el selector va sin los suyos
          (antes «Elige función» salía dos veces, como título y como rótulo). */}
        <EventPicker
          bare
          events={events}
          loading={loading}
          filter={filter}
          onFilterChange={setFilter}
          showHotkeys
          onSelect={(row) => openVenta(row.id)}
        />
      </PaginaV5>
    </PosShell>
  );
}
