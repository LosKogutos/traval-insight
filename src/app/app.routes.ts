import { Routes } from '@angular/router';
import { TravelMapComponent } from './travel-map/travel-map';

export const routes: Routes = [
    { path: '', pathMatch: 'full', component: TravelMapComponent },
];
