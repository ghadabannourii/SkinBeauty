import { SetMetadata } from '@nestjs/common';

/** Marque une route comme accessible sans JWT (health, Swagger). */
export const IS_PUBLIC_KEY = 'isPublic';
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
