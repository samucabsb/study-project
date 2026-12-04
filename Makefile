.PHONY: install dev check test e2e build docker-build docker-run

install:
	npm ci

dev:
	npm run dev

check:
	npm run check

test:
	npm run test

e2e:
	npm run test:e2e

build:
	npm run build

docker-build:
	docker build -t parallax-studio:local .

docker-run:
	docker run --rm -p 8080:8080 parallax-studio:local
