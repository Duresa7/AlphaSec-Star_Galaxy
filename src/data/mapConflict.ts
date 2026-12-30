export class MapConflictError extends Error {
  constructor() {
    super('The saved map changed. Review the latest version before saving.');
  }
}
