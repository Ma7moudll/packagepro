# render-prototype.ts — stated assumptions

`specForProduct` in `render-prototype.ts` maps catalogue dimensions to
a library spec per generator type. The values below are hard-coded in
that mapping. They are **unreviewed assumptions**: chosen when the
prototype was written, not sourced from stock data, supplier sheets, or
any reviewed specification, and they are not manufacturing claims. Each
is labelled `UNREVIEWED ASSUMPTION` where it is used in the code.

| Value | Where it is used |
|---|---|
| thickness 1.5 mm | mailer, pizza, pillow, snaplock, autobottom, tuck cases |
| thickness 2 mm | rsc case; rigid, rigid_magnetic, magnethinge cases; pocket case (as height = thickness) |
| thickness 1 mm | sleeve, carrier cases; envelope case |
| thickness 0.5 mm | cup, tube, pouch cases |
| envelope flap depth 40 mm | envelope case (the spec height field; the library's flapHeight default) |
| strip segment length 500 mm | strip case, ribbon only |
| strip segment length 1000 mm | strip case, the tape products |
| nominal height 1 mm | bag, flat, disc, sewnbag, strip, footprint cases (the spec height field, which several generator contracts define as the nominal thickness) |

Changing any of these changes generated blanks for the affected
products and is a product decision, not a cleanup. The batch T28
Part 2 plan covers how a real thickness value could reach this mapping
from the editor.
