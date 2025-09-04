import { Injectable } from '@angular/core';

@Injectable({
  providedIn: 'root'
})
export class FaceService {

   constructor() {}

  captureFromCanvas(canvas: HTMLCanvasElement): string {
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    return dataUrl.replace(/^data:image\/jpeg;base64,/, '');
  }
}
