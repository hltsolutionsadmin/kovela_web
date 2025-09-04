import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';

@Injectable({
  providedIn: 'root'
})
export class ApiService {

   private baseUrl = 'https://localhost:7056/api/face'; // Update with your backend URL

  constructor(private http: HttpClient) {}
  

  verifyFace(base64Image: string): Observable<any> {
    // send only Base64 string without prefix
    return this.http.post<any>(`${this.baseUrl}/check`, { Base64Image: base64Image });
  }

  enrollFace(base64Image: string): Observable<any> {
    return this.http.post<any>(`${this.baseUrl}/enroll`, { Base64Image: base64Image });
  }

   storeUserDetails(details: { faceId: number; name: string | null; phoneNumber: string | null }): Observable<any> {
    return this.http.post(`${this.baseUrl}/storeUserDetails`, details);
  }
}
