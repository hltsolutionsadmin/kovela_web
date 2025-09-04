import { Component, ElementRef, ViewChild,OnInit, OnDestroy } from '@angular/core';
import { FaceService } from '../../services/face.service';
import { ApiService } from '../../services/api.service';
import * as faceapi from 'face-api.js';

@Component({
  selector: 'app-face-check',
  templateUrl: './face-check.component.html',
  styleUrl: './face-check.component.scss'
})
export class FaceCheckComponent implements OnInit, OnDestroy {
  @ViewChild('video', { static: true }) videoRef!: ElementRef<HTMLVideoElement>;
  @ViewChild('canvas', { static: true }) canvasRef!: ElementRef<HTMLCanvasElement>;
  @ViewChild('overlayCanvas', { static: true }) overlayCanvasRef!: ElementRef<HTMLCanvasElement>;

  cameras: MediaDeviceInfo[] = [];
  selectedDeviceId: string | null = null;
  stream: MediaStream | null = null;

  messageSnackbar = 'Click "Open Camera" to begin';
  status: 'idle' | 'no-camera' | 'ready' | 'checking' | 'preview' = 'idle';
  selectedFace: faceapi.Rect | null = null;

  showGuidelines: boolean = true;
  showUserDetailsPopup: boolean = false;
  userDetails: { faceId?: number; name?: string; phoneNumber?: string } = {};
  result: { type: 'existing' | 'new' | null; distance?: string | null; thumbnails?: string[] } = { type: null };

  private detectionInterval: number | null = null;
  private detectedFaces: faceapi.Rect[] = [];

  constructor(private faceSvc: FaceService, private apiService: ApiService) {}

  async ngOnInit() {
    await this.loadFaceModels();
    await this.refreshDevices();

    try {
      if ('permissions' in navigator) {
        const perm: any = await (navigator as any).permissions.query({ name: 'camera' });
        if (perm.state === 'denied') {
          this.status = 'no-camera';
          this.messageSnackbar = 'Camera permission is blocked in browser settings. Please allow it.';
          return;
        }
      }
    } catch (err) {
      console.warn('Permissions API not available in this browser');
    }

    if (!this.cameras.length) {
      this.status = 'no-camera';
      this.messageSnackbar = 'No camera found. Connect a camera or check permissions.';
    }
  }

  ngOnDestroy(): void {
    this.stopStream();
    if (this.detectionInterval) {
      cancelAnimationFrame(this.detectionInterval);
    }
    // Remove event listeners to prevent memory leaks
    const overlayCanvas = this.overlayCanvasRef.nativeElement;
    overlayCanvas.removeEventListener('click', this.handleCanvasClick.bind(this));
    overlayCanvas.removeEventListener('touchstart', this.handleCanvasTouch.bind(this));
  }

  toggleView() {
    this.showGuidelines = !this.showGuidelines;
  }

  private async loadFaceModels() {
    const modelUrl = '/assets/models';
    await faceapi.nets.tinyFaceDetector.loadFromUri(modelUrl);
  }

  private async refreshDevices() {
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

  async openCamera() {
    if (!this.selectedDeviceId) {
      this.status = 'no-camera';
      this.messageSnackbar = 'No camera selected/connected.';
      return;
    }

    if (!(location.protocol === 'https:' || location.hostname === 'localhost')) {
      this.messageSnackbar = '⚠️ Camera access requires HTTPS or localhost in Chrome.';
      return;
    }

    this.stopStream();

    try {
      this.stream = await this.tryGetStream(this.selectedDeviceId);
      const video = this.videoRef.nativeElement;
      video.srcObject = this.stream;
      await video.play();

      this.status = 'ready';
      this.messageSnackbar = 'Camera ready. Click or tap on a face to select it, then click "Capture & Check".';
      this.showElement('video');
      this.startFaceDetection();
    } catch (err: any) {
      console.error('Camera access error:', err);

      if (err.name === 'NotAllowedError') {
        this.messageSnackbar = '❌ Camera permission denied. Please allow access in browser settings.';
      } else if (err.name === 'NotFoundError') {
        this.messageSnackbar = '❌ No camera device found.';
      } else {
        this.messageSnackbar = `Unable to access camera: ${err.message || err}`;
      }

      this.status = 'no-camera';
    }
  }

  private async tryGetStream(deviceId: string, retries = 1): Promise<MediaStream> {
    try {
      return await navigator.mediaDevices.getUserMedia({
        video: { deviceId: { exact: deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false
      });
    } catch (err: any) {
      if (err.name === 'AbortError' && retries > 0) {
        console.warn('Camera timed out, retrying...');
        await new Promise(res => setTimeout(res, 500));
        return this.tryGetStream(deviceId, retries - 1);
      }
      throw err;
    }
  }

  stopStream() {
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
    const overlayCanvas = this.overlayCanvasRef.nativeElement;
    overlayCanvas.removeEventListener('click', this.handleCanvasClick.bind(this));
    overlayCanvas.removeEventListener('touchstart', this.handleCanvasTouch.bind(this));
  }

  private base64ToDataUrl(b64?: string | null): string | null {
    if (!b64) return null;
    b64 = b64.trim();
    if (b64.startsWith('data:')) {
      return b64;
    }
    return `data:image/jpeg;base64,${b64}`;
  }

  private startFaceDetection() {
    const video = this.videoRef.nativeElement;
    const overlayCanvas = this.overlayCanvasRef.nativeElement;
    overlayCanvas.width = video.videoWidth || 640;
    overlayCanvas.height = video.videoHeight || 480;

    // Add event listeners for click and touch
    overlayCanvas.addEventListener('click', this.handleCanvasClick.bind(this));
    overlayCanvas.addEventListener('touchstart', this.handleCanvasTouch.bind(this));

    const detect = async () => {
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

      // Draw red boxes for all faces, green for selected face
      this.detectedFaces.forEach((box, index) => {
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
        this.messageSnackbar = 'No faces detected. Please position a person in the frame.';
        this.selectedFace = null;
      } else if (!this.selectedFace) {
        this.messageSnackbar = 'Click or tap on a face to select it for capture.';
      } else {
        this.messageSnackbar = 'Face selected. Click "Capture & Check" to proceed.';
      }

      this.detectionInterval = requestAnimationFrame(() => {
        setTimeout(detect, 100);
      });
    };

    this.detectionInterval = requestAnimationFrame(() => {
      setTimeout(detect, 100);
    });
  }

  private handleCanvasClick(event: MouseEvent) {
    this.handleCanvasInteraction(event.clientX, event.clientY);
  }

  private handleCanvasTouch(event: TouchEvent) {
    event.preventDefault(); // Prevent scrolling or other default touch behaviors
    const touch = event.touches[0];
    this.handleCanvasInteraction(touch.clientX, touch.clientY);
  }

  private handleCanvasInteraction(clientX: number, clientY: number) {
    if (this.status !== 'ready') return;

    const canvas = this.overlayCanvasRef.nativeElement;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width; // Scale factor for canvas vs. CSS size
    const scaleY = canvas.height / rect.height;
    const x = (clientX - rect.left) * scaleX;
    const y = (clientY - rect.top) * scaleY;

    console.log('Click/Touch at:', { x, y, clientX, clientY, scaleX, scaleY }); // Debug log
    console.log('Detected faces:', this.detectedFaces); // Debug log

    // Find the face box that contains the scaled click/touch coordinates
    this.selectedFace = null;
    for (const box of this.detectedFaces) {
      if (
        x >= box.x &&
        x <= box.x + box.width &&
        y >= box.y &&
        y <= box.y + box.height
      ) {
        this.selectedFace = box;
        this.messageSnackbar = 'Face selected. Click "Capture & Check" to proceed.';
        console.log('Selected face:', box); // Debug log
        break;
      }
    }

    if (!this.selectedFace && this.detectedFaces.length > 0) {
      this.messageSnackbar = 'Click or tap on a face to select it for capture.';
    }
  }

  async captureAndCheck() {
    if (this.status !== 'ready' || !this.selectedFace) return;

    const video = this.videoRef.nativeElement;
    const canvas = this.canvasRef.nativeElement;
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    const box = this.selectedFace;
    const padding = Math.max(box.width, box.height) * 0.2; // 20% padding
    const cropCanvas = document.createElement('canvas');
    cropCanvas.width = box.width + 2 * padding;
    cropCanvas.height = box.height + 2 * padding;
    const cropCtx = cropCanvas.getContext('2d')!;
    cropCtx.drawImage(
      canvas,
      box.x - padding,
      box.y - padding,
      box.width + 2 * padding,
      box.height + 2 * padding,
      0,
      0,
      cropCanvas.width,
      cropCanvas.height
    );

    const imageData = cropCtx.getImageData(0, 0, cropCanvas.width, cropCanvas.height);
    const brightness = this.calculateAverageBrightness(imageData.data);
    if (brightness < 50) {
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
      const response: any = await this.apiService.verifyFace(imageBase64).toPromise();

      console.log('verifyFace response:', response);

      let thumbnails: string[] = [];

      if (response && Array.isArray(response.matches)) {
        thumbnails = response.matches
          .map((m: any) => this.base64ToDataUrl(m.thumbnail))
          .filter((t: string | null) => !!t) as string[];
      } else if (response && Array.isArray(response.thumbnails)) {
        thumbnails = response.thumbnails.map((t: string) => this.base64ToDataUrl(t)).filter(Boolean) as string[];
      }

      const score = typeof response.bestScore === 'number' ? response.bestScore : response.distance;

      this.status = 'preview';
      this.result = {
        type: response.type,
        distance: (typeof score === 'number') ? score.toFixed(3) : (score ?? null),
        thumbnails
      };

      if (!thumbnails.length && response.type === 'existing') {
        this.messageSnackbar = 'User exists but no thumbnail available to show.';
      } else if (thumbnails.length) {
        this.messageSnackbar = 'Similar matches found. Confirm visually or press Okay.';
      } else {
        this.messageSnackbar = 'No match found. Click Enroll to register this face.';
      }

    } catch (err: any) {
      if (err === 400) {
        this.messageSnackbar = 'Capture the image in a correct position';
      } else {
        console.error('Check face error:', err);
        this.messageSnackbar = 'Error checking face: ' + (err?.message || 'Unknown error');
      }
      this.status = 'ready';
      this.showElement('video');
    }
  }

  async enroll() {
    if (!this.result.type || this.result.type !== 'new') return;

    const canvas = this.canvasRef.nativeElement;
    const imageBase64 = this.faceSvc.captureFromCanvas(canvas);

    try {
      const response: any = await this.apiService.enrollFace(imageBase64).toPromise();
      this.messageSnackbar = response?.message || 'Enrolled successfully';
      
      this.userDetails = { faceId: response.faceId, name: '', phoneNumber: '' };
      this.showUserDetailsPopup = true;
    } catch (err: any) {
      console.error('Enroll face error:', err);
      this.messageSnackbar = 'Error enrolling face: ' + (err?.message || 'Unknown error');
      this.showElement('video');
      this.status = 'ready';
    }
  }

  async saveUserDetails() {
    if (!this.userDetails.faceId) {
      this.messageSnackbar = 'Error: No faceId available for storing details.';
      this.showUserDetailsPopup = false;
      this.resetToCamera();
      return;
    }

    try {
      const response: any = await this.apiService.storeUserDetails({
        faceId: this.userDetails.faceId,
        name: this.userDetails.name || null,
        phoneNumber: this.userDetails.phoneNumber || null
      }).toPromise();

      this.messageSnackbar = response?.message || 'User details saved successfully';
      this.showUserDetailsPopup = false;
      this.resetToCamera();
    } catch (err: any) {
      console.error('Store user details error:', err);
      this.messageSnackbar = 'Error saving user details: ' + (err?.message || 'Unknown error');
      this.showUserDetailsPopup = false;
      this.resetToCamera();
    }
  }

  skipUserDetails() {
    this.showUserDetailsPopup = false;
    this.resetToCamera();
  }

  async onOkay() {
    this.resetToCamera();
  }

  private resetToCamera() {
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

  private showElement(element: 'video' | 'canvas') {
    const video = this.videoRef.nativeElement;
    const canvas = this.canvasRef.nativeElement;
    const overlayCanvas = this.overlayCanvasRef.nativeElement;
    video.style.display = element === 'video' ? 'block' : 'none';
    canvas.style.display = element === 'canvas' ? 'block' : 'none';
    overlayCanvas.style.display = element === 'video' ? 'block' : 'none';
  }
}
