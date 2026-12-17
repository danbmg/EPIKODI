// Erreur prévue, dont le message est montré tel quel à l'utilisateur.
export class UserError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UserError';
  }
}
