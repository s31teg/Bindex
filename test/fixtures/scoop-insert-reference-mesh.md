# scoop-insert-reference-mesh.json

A triangle mesh (700 triangles, millimetres) of the original design of the scoop insert at its default dimensions. It holds only coordinates: `coords` is `[x0, y0, z0, x1, ...]` and `indices` is `[a, b, c, ...]`. Its own volume is 42553.796 mm3 and its area 9169.919 mm2, against 42552.318 and 9170.059 for the design itself.

`test/insert-geometry.test.ts` measures the generated shape against it at the defaults. It is not used for anything else.
