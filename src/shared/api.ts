// Contrat entre le renderer et le process principal : tout ce que la page peut demander passe par ici.
export interface EpikodiApi {
  getVersion(): Promise<string>;
}
