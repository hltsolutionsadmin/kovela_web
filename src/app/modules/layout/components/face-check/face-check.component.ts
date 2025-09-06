import { Component, ElementRef, ViewChild, OnInit, OnDestroy } from '@angular/core';
import { FaceService } from '../../services/face.service';
import { ApiService } from '../../services/api.service';
import * as faceapi from 'face-api.js';
import { firstValueFrom } from 'rxjs';

type Status = 'idle' | 'no-camera' | 'ready' | 'checking' | 'preview';
type ResultType = 'existing' | 'new' | null;

interface UserDetails {
  faceId?: number;
  name?: string;
  phoneNumber?: string;
}

interface FaceResult {
  type: ResultType;
  distance?: string | null;
  thumbnails?: string[];
}

@Component({
  selector: 'app-face-check',
  templateUrl: './face-check.component.html',
  styleUrl: './face-check.component.scss'
})
export class FaceCheckComponent implements OnInit, OnDestroy {
  @ViewChild('video', { static: true }) private videoRef!: ElementRef<HTMLVideoElement>;
  @ViewChild('canvas', { static: true }) private canvasRef!: ElementRef<HTMLCanvasElement>;
  @ViewChild('overlayCanvas', { static: true }) private overlayCanvasRef!: ElementRef<HTMLCanvasElement>;

  cameras: MediaDeviceInfo[] = [];
  selectedDeviceId: string | null = null;
  stream: MediaStream | null = null;

  messageSnackbar = 'Click "Open Camera" to begin';
  status: Status = 'idle';
  selectedFace: faceapi.Rect | null = null;

  showGuidelines = true;
  showUserDetailsPopup = false;
  userDetails: UserDetails = {};
  result: FaceResult = { type: null };

  private detectionInterval: number | null = null;
  private detectedFaces: faceapi.Rect[] = [];
  private readonly overlayClickHandler = this.handleCanvasClick.bind(this);
  private readonly overlayTouchHandler = this.handleCanvasTouch.bind(this);

  constructor(
    private readonly faceSvc: FaceService,
    private readonly apiService: ApiService
  ) {}

  async ngOnInit(): Promise<void> {
    await this.loadFaceModels();
  }

  ngOnDestroy(): void {
    this.stopStream();
    this.removeOverlayListeners();
  }

  toggleView(): void {
    this.showGuidelines = !this.showGuidelines;
  }

  private async loadFaceModels(): Promise<void> {
    const modelUrl = '/assets/models';
    await faceapi.nets.tinyFaceDetector.loadFromUri(modelUrl);
  }

  private async refreshDevices(): Promise<void> {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      this.cameras = devices.filter(d => d.kind === 'videoinput');
      if (!this.selectedDeviceId && this.cameras.length) {
        this.selectedDeviceId = this.cameras[0].deviceId;
      }
    } catch (err) {
      console.error('Error enumerating devices:', err);
      this.cameras = [];
    }
  }

  async openCamera(): Promise<void> {
    if (!(location.protocol === 'https:' || location.hostname === 'localhost')) {
      this.messageSnackbar = '⚠️ Camera access requires HTTPS or localhost.';
      return;
    }

    this.stopStream();

    try {
      const constraints: MediaStreamConstraints = {
        video: this.selectedDeviceId
          ? { deviceId: { exact: this.selectedDeviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
          : { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false
      };

      this.stream = await navigator.mediaDevices.getUserMedia(constraints);
      await this.refreshDevices();

      const video = this.videoRef.nativeElement;
      video.srcObject = this.stream;
      await video.play();

      this.status = 'ready';
      this.messageSnackbar = 'Camera ready. Tap on a face to select, then click "Capture & Check".';
      this.showElement('video');
      this.startFaceDetection();

    } catch (err: any) {
      console.error('Camera access error:', err);
      this.status = 'no-camera';

      if (this.selectedDeviceId) {
        try {
          this.stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
            audio: false
          });
          const video = this.videoRef.nativeElement;
          video.srcObject = this.stream;
          await video.play();
          this.status = 'ready';
          this.messageSnackbar = 'Camera ready (using fallback).';
          this.showElement('video');
          this.startFaceDetection();
          return;
        } catch (fallbackErr) {
          console.error('Fallback also failed:', fallbackErr);
        }
      }

      this.messageSnackbar = this.mapCameraError(err);
    }
  }

  stopStream(): void {
    if (this.stream) {
      this.stream.getTracks().forEach(t => t.stop());
      this.stream = null;
    }
    if (this.detectionInterval) {
      cancelAnimationFrame(this.detectionInterval);
      this.detectionInterval = null;
    }
    this.selectedFace = null;
    this.detectedFaces = [];
    this.removeOverlayListeners();
    this.status = 'idle';
    this.messageSnackbar = 'Click "Open Camera" to begin';
  }

  async onCameraChange(): Promise<void> {
    await this.openCamera();
  }

  private base64ToDataUrl(b64?: string | null): string | null {
    if (!b64) return null;
    const trimmed = b64.trim();
    return trimmed.startsWith('data:')
      ? trimmed
      : `data:image/jpeg;base64,${trimmed}`;
  }

  private startFaceDetection(): void {
    const video = this.videoRef.nativeElement;
    const overlayCanvas = this.overlayCanvasRef.nativeElement;
    overlayCanvas.width = video.videoWidth || 640;
    overlayCanvas.height = video.videoHeight || 480;

    this.addOverlayListeners();

    const detect = async (): Promise<void> => {
      if (this.status !== 'ready') {
        this.selectedFace = null;
        return;
      }

      const canvas = this.canvasRef.nativeElement;
      canvas.width = video.videoWidth || 640;
      canvas.height = video.videoHeight || 480;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

      const overlayCtx = overlayCanvas.getContext('2d')!;
      overlayCtx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);

      const detections = await faceapi.detectAllFaces(canvas, new faceapi.TinyFaceDetectorOptions());
      this.detectedFaces = detections.map(d => d.box);

      this.detectedFaces.forEach(box => {
        const isSelected = this.selectedFace &&
          box.x === this.selectedFace.x &&
          box.y === this.selectedFace.y &&
          box.width === this.selectedFace.width &&
          box.height === this.selectedFace.height;

        overlayCtx.strokeStyle = isSelected ? 'green' : 'red';
        overlayCtx.lineWidth = 2;
        overlayCtx.strokeRect(box.x, box.y, box.width, box.height);
      });

      if (this.detectedFaces.length === 0) {
        this.messageSnackbar = 'No faces detected. Please position properly.';
        this.selectedFace = null;
      } else if (!this.selectedFace) {
        this.messageSnackbar = 'Tap a face to select it for capture.';
      } else {
        this.messageSnackbar = 'Face selected. Click "Capture & Check".';
      }

      this.detectionInterval = requestAnimationFrame(() => setTimeout(detect, 100));
    };

    this.detectionInterval = requestAnimationFrame(() => setTimeout(detect, 100));
  }

  private handleCanvasClick(event: MouseEvent): void {
    this.handleCanvasInteraction(event.clientX, event.clientY);
  }

  private handleCanvasTouch(event: TouchEvent): void {
    event.preventDefault();
    const touch = event.touches[0];
    this.handleCanvasInteraction(touch.clientX, touch.clientY);
  }

  private handleCanvasInteraction(clientX: number, clientY: number): void {
    if (this.status !== 'ready') return;

    const canvas = this.overlayCanvasRef.nativeElement;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const x = (clientX - rect.left) * scaleX;
    const y = (clientY - rect.top) * scaleY;

    this.selectedFace = this.detectedFaces.find(
      box => x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height
    ) || null;

    this.messageSnackbar = this.selectedFace
      ? 'Face selected. Click "Capture & Check".'
      : 'Tap a face to select it.';
  }

  async captureAndCheck(): Promise<void> {
    if (this.status !== 'ready' || !this.selectedFace) return;

    const video = this.videoRef.nativeElement;
    const canvas = this.canvasRef.nativeElement;
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    const box = this.selectedFace;
    const padding = Math.max(box.width, box.height) * 0.2;
    const cropCanvas = document.createElement('canvas');
    cropCanvas.width = box.width + 2 * padding;
    cropCanvas.height = box.height + 2 * padding;
    const cropCtx = cropCanvas.getContext('2d')!;
    cropCtx.drawImage(
      canvas,
      box.x - padding, box.y - padding,
      box.width + 2 * padding, box.height + 2 * padding,
      0, 0, cropCanvas.width, cropCanvas.height
    );

    const imageData = cropCtx.getImageData(0, 0, cropCanvas.width, cropCanvas.height);
    if (this.calculateAverageBrightness(imageData.data) < 50) {
      this.messageSnackbar = 'Lighting is too low. Improve lighting and try again.';
      this.showElement('video');
      this.status = 'ready';
      return;
    }

    const imageBase64 = this.faceSvc.captureFromCanvas(cropCanvas);

    this.showElement('canvas');
    this.status = 'checking';
    this.messageSnackbar = 'Sending image to server...';

    try {
      const response: any = await firstValueFrom(this.apiService.verifyFace(imageBase64));
      const thumbnails = (response?.matches || response?.thumbnails || [])
        .map((m: any) => this.base64ToDataUrl(m.thumbnail ?? m))
        .filter(Boolean) as string[];

      const score = typeof response.bestScore === 'number' ? response.bestScore : response.distance;

      this.status = 'preview';
      this.result = {
        type: response.type,
        distance: typeof score === 'number' ? score.toFixed(3) : score ?? null,
        thumbnails
      };

      if (!thumbnails.length && response.type === 'existing') {
        this.messageSnackbar = 'User exists but no thumbnail available.';
      } else if (thumbnails.length) {
        this.messageSnackbar = 'Similar matches found. Confirm visually.';
      } else {
        this.messageSnackbar = 'No match. Click Enroll to register.';
      }

    } catch (err: any) {
      console.error('Check face error:', err);
      this.messageSnackbar = err === 400
        ? 'Capture the image in correct position'
        : 'Error checking face: ' + (err?.message || 'Unknown error');
      this.status = 'ready';
      this.showElement('video');
    }
  }

  async enroll(): Promise<void> {
    if (this.result.type !== 'new') return;

    const canvas = this.canvasRef.nativeElement;
    const imageBase64 = this.faceSvc.captureFromCanvas(canvas);

    try {
      const response: any = await firstValueFrom(this.apiService.enrollFace(imageBase64));
      this.messageSnackbar = response?.message || 'Enrolled successfully';
      this.userDetails = { faceId: response.faceId, name: '', phoneNumber: '' };
      this.showUserDetailsPopup = true;
    } catch (err: any) {
      console.error('Enroll error:', err);
      this.messageSnackbar = 'Error enrolling face: ' + (err?.message || 'Unknown error');
      this.showElement('video');
      this.status = 'ready';
    }
  }

  async saveUserDetails(): Promise<void> {
    if (!this.userDetails.faceId) {
      this.messageSnackbar = 'Error: No faceId for storing details.';
      this.showUserDetailsPopup = false;
      this.resetToCamera();
      return;
    }

    try {
      const response: any = await firstValueFrom(
        this.apiService.storeUserDetails({
          faceId: this.userDetails.faceId,
          name: this.userDetails.name || null,
          phoneNumber: this.userDetails.phoneNumber || null
        })
      );
      this.messageSnackbar = response?.message || 'User details saved';
    } catch (err: any) {
      console.error('Store user details error:', err);
      this.messageSnackbar = 'Error saving details: ' + (err?.message || 'Unknown error');
    } finally {
      this.showUserDetailsPopup = false;
      this.resetToCamera();
    }
  }

  skipUserDetails(): void {
    this.showUserDetailsPopup = false;
    this.resetToCamera();
  }

  onOkay(): void {
    this.resetToCamera();
  }

  private resetToCamera(): void {
    this.result = { type: null };
    this.status = 'ready';
    this.selectedFace = null;
    this.detectedFaces = [];
    this.showElement('video');
    this.userDetails = {};
    this.openCamera();
  }

  private calculateAverageBrightness(data: Uint8ClampedArray): number {
    let total = 0;
    for (let i = 0; i < data.length; i += 4) {
      total += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    }
    return total / (data.length / 4);
  }

  private showElement(element: 'video' | 'canvas'): void {
    const video = this.videoRef.nativeElement;
    const canvas = this.canvasRef.nativeElement;
    const overlayCanvas = this.overlayCanvasRef.nativeElement;
    video.style.display = element === 'video' ? 'block' : 'none';
    canvas.style.display = element === 'canvas' ? 'block' : 'none';
    overlayCanvas.style.display = element === 'video' ? 'block' : 'none';
  }

  private addOverlayListeners(): void {
    const overlayCanvas = this.overlayCanvasRef.nativeElement;
    overlayCanvas.addEventListener('click', this.overlayClickHandler);
    overlayCanvas.addEventListener('touchstart', this.overlayTouchHandler);
  }

  private removeOverlayListeners(): void {
    const overlayCanvas = this.overlayCanvasRef?.nativeElement;
    overlayCanvas?.removeEventListener('click', this.overlayClickHandler);
    overlayCanvas?.removeEventListener('touchstart', this.overlayTouchHandler);
  }

  private mapCameraError(err: any): string {
    switch (err?.name) {
      case 'NotAllowedError':
      case 'PermissionDeniedError':
        return '❌ Camera permission denied.';
      case 'NotFoundError':
        return '❌ No camera device found.';
      case 'NotReadableError':
        return '❌ Camera is already in use.';
      case 'AbortError':
        return '❌ Camera device timed out.';
      default:
        return `Unable to access camera: ${err?.message || err}`;
    }
  }
}
