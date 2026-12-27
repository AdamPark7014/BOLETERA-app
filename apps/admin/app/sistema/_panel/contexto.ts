'use client';

import { createContext, useContext } from 'react';

/** Verdadero dentro del panel nuevo (`SISTEMA_UNICO`): las pantallas de siempre se ven igual con él apagado. */
export const EnPanelNuevo = createContext(false);
export const usePanelNuevo = () => useContext(EnPanelNuevo);
