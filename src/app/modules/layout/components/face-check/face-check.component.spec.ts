import { ComponentFixture, TestBed } from '@angular/core/testing';

import { FaceCheckComponent } from './face-check.component';

describe('FaceCheckComponent', () => {
  let component: FaceCheckComponent;
  let fixture: ComponentFixture<FaceCheckComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [FaceCheckComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(FaceCheckComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
