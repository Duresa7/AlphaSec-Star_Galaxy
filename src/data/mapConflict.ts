export class MapConflictError extends Error {
  constructor() {
    super('The saved map changed. Review the latest version before saving.');
  }
}

/** What is stored is not a list, so writing a list over it could destroy something. */
export class UnreadableListError extends Error {
  constructor(name: string, what: 'planets' | 'ships') {
    super(`The ${what} stored for ${name} cannot be read, so your change to them was not saved.`);
  }
}
