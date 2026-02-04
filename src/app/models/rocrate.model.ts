export class ROCrate {
  private data: object;
  private _type: string | null = null;

  constructor(jsonLD: object) {
    this.data = jsonLD;
  }

  public get jsonLD(): object {
    return this.data;
  }

  public get rootDataSet(): any {
    return this.findGraphEntity('./', 'Dataset');
  }

  public get mainEntity(): any {
    let root = this.rootDataSet;
    return root && root.mainEntity
      ? this.findGraphEntity(root.mainEntity['@id'])
      : null;
  }

  public get workflowType(): string | null {
    if (!this._type || this._type === undefined) {
      let mainEntity: any = this.mainEntity;
      if (mainEntity) {
        let programminLanguage = this.findGraphEntity(
          mainEntity['programmingLanguage']['@id']
        );
        if (programminLanguage) {
          this._type = this.normalizeWorkflowTypeName(
            ('' + programminLanguage['name']).toLowerCase()
          );
          return this._type;
        }
      }
    }
    return this._type;
  }

  private normalizeWorkflowTypeName(type: string): string {
    if (type === 'common workflow language') return 'cwl';
    if (type === 'unrecognized workflow type') return 'unknown';
    return type;
  }

  public get graphEntities(): [] | null {
    return this.data && '@graph' in this.data
      ? (this.data['@graph'] as [])
      : null;
  }

  public listGraphEntityIdentifiers(): any[] {
    let entities: [] | null = this.graphEntities;
    return entities
      ? entities.map(function (e) {
          return e['@id'];
        })
      : [];
  }

  public findGraphEntity(id: string, type: string | null = null) {
    let entities: [] | null = this.graphEntities;
    if (!entities) return null;
    return entities.find(
      (e: any) => e['@id'] === id && (!type || e['@type'] === type)
    );
  }
}
