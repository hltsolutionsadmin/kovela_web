import { Injectable } from '@angular/core';
import Dexie, { Table } from 'dexie';

export interface StoredFace {
  id?: number;
  descriptor: number[];
  createdAt: number;
  thumbnail?: string;
}

class FaceDB extends Dexie {
  faces!: Table<StoredFace, number>;
  constructor() {
    super('FaceDB');
    this.version(1).stores({
      faces: '++id, createdAt'
    });
  }
}


@Injectable({
  providedIn: 'root'
})
export class DbService {

  constructor() { }

 private db = new FaceDB();
  async addFace(descriptor: number[], thumbnail?: string) {
    return this.db.faces.add({ descriptor, createdAt: Date.now(), thumbnail });
  }

  async getAllFaces(): Promise<StoredFace[]> {
    return this.db.faces.toArray();
  }

  async count(): Promise<number> {
    return this.db.faces.count();
  }
}
