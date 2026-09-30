import React from "react";

interface VeterinarySilverIconProps {
  className?: string;
}

export const VeterinarySilverIcon: React.FC<VeterinarySilverIconProps> = ({ className = "" }) => {
  return (
    <svg viewBox="0 0 1000 790" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
      <defs>
        {/* Основной серебряный градиент заливки (как у контура щита) */}
        <linearGradient id="vet-silver-body" x1="20%" y1="10%" x2="80%" y2="90%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.98" />
          <stop offset="30%" stopColor="#F4F8FD" stopOpacity="0.95" />
          <stop offset="65%" stopColor="#E5EDF8" stopOpacity="0.90" />
          <stop offset="100%" stopColor="#D2DFEE" stopOpacity="0.85" />
        </linearGradient>

        {/* Скошенный контур (Bevel) с эффектом хрома / серебряного блеска */}
        <linearGradient id="vet-silver-stroke" x1="15%" y1="0%" x2="85%" y2="100%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="1" />
          <stop offset="35%" stopColor="#E2ECF8" stopOpacity="0.9" />
          <stop offset="70%" stopColor="#ADC2EB" stopOpacity="0.75" />
          <stop offset="100%" stopColor="#8CA5D3" stopOpacity="0.6" />
        </linearGradient>

        {/* Дополнительный верхний световой блик с чистым белым зеркалом */}
        <linearGradient id="vet-silver-sheen" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.5" />
          <stop offset="45%" stopColor="#FFFFFF" stopOpacity="0.0" />
          <stop offset="100%" stopColor="#96AAD3" stopOpacity="0.15" />
        </linearGradient>
      </defs>

      <g>
        <path d="M 417 239 L 394 238 L 363 243 L 346 250 L 327 263 L 310 282 L 296 307 L 285 336 L 279 363 L 278 422 L 280 442 L 287 477 L 297 505 L 314 536 L 334 558 L 356 571 L 374 576 L 405 576 L 436 569 L 473 555 L 520 529 L 559 501 L 587 474 L 603 453 L 609 441 L 614 422 L 612 395 L 598 361 L 575 328 L 549 301 L 518 277 L 483 258 L 450 246 Z" fill="url(#vet-silver-body)" stroke="url(#vet-silver-stroke)" strokeWidth="3.5" strokeLinejoin="round" />
        <path d="M 417 239 L 394 238 L 363 243 L 346 250 L 327 263 L 310 282 L 296 307 L 285 336 L 279 363 L 278 422 L 280 442 L 287 477 L 297 505 L 314 536 L 334 558 L 356 571 L 374 576 L 405 576 L 436 569 L 473 555 L 520 529 L 559 501 L 587 474 L 603 453 L 609 441 L 614 422 L 612 395 L 598 361 L 575 328 L 549 301 L 518 277 L 483 258 L 450 246 Z" fill="url(#vet-silver-sheen)" style={{ mixBlendMode: "overlay" }} />
        <path d="M 907 13 L 770 195 L 754 191 L 735 213 L 700 193 L 670 197 L 598 300 L 633 359 L 645 402 L 642 447 L 615 496 L 556 548 L 468 597 L 423 661 L 379 646 L 359 646 L 351 652 L 351 666 L 365 688 L 416 733 L 480 767 L 507 774 L 523 772 L 533 766 L 531 749 L 495 706 L 538 643 L 600 683 L 614 683 L 628 673 L 637 645 L 611 622 L 820 301 L 817 272 L 791 248 L 804 221 L 790 206 Z" fill="url(#vet-silver-body)" stroke="url(#vet-silver-stroke)" strokeWidth="3.5" strokeLinejoin="round" />
        <path d="M 907 13 L 770 195 L 754 191 L 735 213 L 700 193 L 670 197 L 598 300 L 633 359 L 645 402 L 642 447 L 615 496 L 556 548 L 468 597 L 423 661 L 379 646 L 359 646 L 351 652 L 351 666 L 365 688 L 416 733 L 480 767 L 507 774 L 523 772 L 533 766 L 531 749 L 495 706 L 538 643 L 600 683 L 614 683 L 628 673 L 637 645 L 611 622 L 820 301 L 817 272 L 791 248 L 804 221 L 790 206 Z" fill="url(#vet-silver-sheen)" style={{ mixBlendMode: "overlay" }} />
        <path d="M 95 339 L 90 347 L 86 360 L 85 371 L 87 382 L 94 397 L 101 407 L 113 419 L 119 423 L 131 429 L 146 433 L 154 434 L 173 434 L 180 433 L 190 430 L 200 425 L 207 420 L 216 409 L 219 403 L 222 392 L 222 377 L 218 362 L 214 354 L 209 347 L 201 339 L 186 329 L 177 325 L 159 320 L 151 319 L 135 319 L 117 323 L 107 328 Z" fill="url(#vet-silver-body)" stroke="url(#vet-silver-stroke)" strokeWidth="3.5" strokeLinejoin="round" />
        <path d="M 95 339 L 90 347 L 86 360 L 85 371 L 87 382 L 94 397 L 101 407 L 113 419 L 119 423 L 131 429 L 146 433 L 154 434 L 173 434 L 180 433 L 190 430 L 200 425 L 207 420 L 216 409 L 219 403 L 222 392 L 222 377 L 218 362 L 214 354 L 209 347 L 201 339 L 186 329 L 177 325 L 159 320 L 151 319 L 135 319 L 117 323 L 107 328 Z" fill="url(#vet-silver-sheen)" style={{ mixBlendMode: "overlay" }} />
        <path d="M 362 54 L 351 58 L 341 65 L 334 73 L 327 85 L 324 93 L 321 106 L 321 130 L 322 136 L 326 149 L 332 161 L 340 172 L 350 181 L 363 188 L 375 191 L 386 191 L 392 190 L 403 186 L 411 181 L 420 172 L 425 165 L 431 153 L 435 138 L 435 119 L 433 108 L 430 98 L 424 85 L 417 75 L 408 66 L 401 61 L 388 55 L 378 53 Z" fill="url(#vet-silver-body)" stroke="url(#vet-silver-stroke)" strokeWidth="3.5" strokeLinejoin="round" />
        <path d="M 362 54 L 351 58 L 341 65 L 334 73 L 327 85 L 324 93 L 321 106 L 321 130 L 322 136 L 326 149 L 332 161 L 340 172 L 350 181 L 363 188 L 375 191 L 386 191 L 392 190 L 403 186 L 411 181 L 420 172 L 425 165 L 431 153 L 435 138 L 435 119 L 433 108 L 430 98 L 424 85 L 417 75 L 408 66 L 401 61 L 388 55 L 378 53 Z" fill="url(#vet-silver-sheen)" style={{ mixBlendMode: "overlay" }} />
        <path d="M 586 103 L 574 100 L 561 100 L 555 101 L 540 107 L 530 114 L 519 125 L 512 135 L 507 145 L 502 161 L 500 174 L 500 186 L 502 198 L 505 207 L 513 220 L 519 226 L 531 233 L 538 235 L 551 236 L 562 234 L 575 229 L 588 220 L 600 208 L 607 198 L 612 188 L 615 179 L 617 169 L 617 149 L 614 134 L 609 123 L 605 117 L 594 107 Z" fill="url(#vet-silver-body)" stroke="url(#vet-silver-stroke)" strokeWidth="3.5" strokeLinejoin="round" />
        <path d="M 586 103 L 574 100 L 561 100 L 555 101 L 540 107 L 530 114 L 519 125 L 512 135 L 507 145 L 502 161 L 500 174 L 500 186 L 502 198 L 505 207 L 513 220 L 519 226 L 531 233 L 538 235 L 551 236 L 562 234 L 575 229 L 588 220 L 600 208 L 607 198 L 612 188 L 615 179 L 617 169 L 617 149 L 614 134 L 609 123 L 605 117 L 594 107 Z" fill="url(#vet-silver-sheen)" style={{ mixBlendMode: "overlay" }} />
        <path d="M 173 149 L 164 158 L 158 169 L 155 180 L 155 201 L 158 212 L 163 223 L 174 238 L 185 248 L 196 255 L 205 259 L 219 263 L 228 264 L 242 263 L 255 259 L 265 253 L 275 243 L 281 231 L 283 223 L 283 206 L 281 196 L 278 188 L 273 178 L 264 166 L 258 160 L 246 151 L 234 145 L 221 141 L 215 140 L 196 140 L 184 143 Z" fill="url(#vet-silver-body)" stroke="url(#vet-silver-stroke)" strokeWidth="3.5" strokeLinejoin="round" />
        <path d="M 173 149 L 164 158 L 158 169 L 155 180 L 155 201 L 158 212 L 163 223 L 174 238 L 185 248 L 196 255 L 205 259 L 219 263 L 228 264 L 242 263 L 255 259 L 265 253 L 275 243 L 281 231 L 283 223 L 283 206 L 281 196 L 278 188 L 273 178 L 264 166 L 258 160 L 246 151 L 234 145 L 221 141 L 215 140 L 196 140 L 184 143 Z" fill="url(#vet-silver-sheen)" style={{ mixBlendMode: "overlay" }} />
      </g>
    </svg>
  );
};
