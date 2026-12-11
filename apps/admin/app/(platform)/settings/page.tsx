import { redirect } from 'next/navigation';

/** «Ajustes» sin sección abría un 404: lleva a la primera sección. */
export default function SettingsIndex() {
  redirect('/settings/organization');
}
