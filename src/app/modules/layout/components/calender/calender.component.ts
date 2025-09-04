import { AfterViewInit,Component, ElementRef, OnDestroy, ViewEncapsulation } from '@angular/core';
declare const dycalendar: any;

@Component({
  selector: 'app-calender',
  templateUrl: './calender.component.html',
  styleUrl: './calender.component.scss',
   encapsulation: ViewEncapsulation.None
})
export class CalenderComponent implements AfterViewInit, OnDestroy {
 private initialized = false;

  constructor(private host: ElementRef<HTMLElement>) {}

  ngAfterViewInit(): void {
    if (typeof dycalendar === 'undefined') {
      console.error('dycalendar script not found. Make sure dycalendar.min.js is loaded.');
      return;
    }

    dycalendar.draw({
      target: '#dycalendar',
      type: 'month',
      highlighttargetdate: true,
      prevnextbutton: 'show'
    });

    this.initialized = true;
  }

  ngOnDestroy(): void {
    if (this.initialized) {
      const el = this.host.nativeElement.querySelector('#dycalendar');
      if (el) el.innerHTML = '';
    }
}
}
