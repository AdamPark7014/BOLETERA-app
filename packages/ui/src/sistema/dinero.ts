import { formatTicketAmount } from '../lib/format';

/** «$1,500» para rótulos de plano y listas; con centavos solo si los hay. El total a cobrar usa `formatTicketAmount`. */
export function dineroCorto(valor: number): string {
  return formatTicketAmount(valor).replace(/\.00$/, '');
}
