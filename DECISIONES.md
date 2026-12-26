# Decisiones

## La gente llega aunque la API se atrase

Muchas pruebas de carga simulan cien usuarios que esperan su respuesta antes de pedir otra cosa. Si la API se atrasa, esos usuarios también, y la prueba deja de apretar justo cuando importa. Aquí llegan personas nuevas a un ritmo fijo, como en la vida real.

## Se cuentan personas, no peticiones

Que el 95 % de las peticiones salga bien no dice mucho si cada persona hace cinco. A una persona le fue bien si ninguna de sus respuestas falló ni tardó más de un segundo. Las que no alcanzaron a entrar también cuentan como mal atendidas.

## Cada corrida empieza igual

La base se copia de una plantilla y la API arranca de nuevo. Así un ritmo no hereda la fila del anterior.

## Después de cada corrida se revisan las citas

Una API rápida que encima citas no sirve. Al terminar se cuentan los empalmes en la base y se compara cuántas citas se confirmaron con cuántas quedaron guardadas. Si algo no cuadra, la medición termina con error.

## El rechazo va por escalones

Con tope de peticiones, primero se le dice que no a quien apenas entra, después a quien busca hora y al final a quien ya está apartando. Rechazar al azar desperdicia el trabajo hecho para alguien que iba a la mitad.

## Lo que se probó y no ayudó

- **No revisar la conexión antes de usarla.** El ahorro no se distinguía del ruido, y esa revisión evita errores cuando PostgreSQL se reinicia.
- **Aflojar la fila de un mismo consultorio.** Era la primera sospecha y no resultó ser un problema: cada reservación tiene tomado el lugar muy poco tiempo.

## Se mide en una máquina vacía

En una computadora con otras cosas abiertas, una versión con menos trabajo llegó a salir peor que la original. Por eso las vueltas publicadas se corren en máquinas de GitHub, tres veces y en equipos distintos, y siempre se muestra la peor.

## k6 como dependencia de Go

`carga/go.mod` fija la versión de k6 y `go.sum` comprueba que sea la misma en todos lados, sin bajar un ejecutable aparte.
