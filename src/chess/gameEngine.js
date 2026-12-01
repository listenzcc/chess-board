import games from '../data/games.json'

const FILES = 'abcdefgh'

export const gameList = games

export function createInitialBoard() {
  const board = {}
  const backRank = ['rook', 'knight', 'bishop', 'queen', 'king', 'bishop', 'knight', 'rook']
  for (let col = 0; col < 8; col++) {
    const file = FILES[col]
    board[`${file}1`] = { type: backRank[col], side: 'white' }
    board[`${file}2`] = { type: 'pawn', side: 'white' }
    board[`${file}7`] = { type: 'pawn', side: 'black' }
    board[`${file}8`] = { type: backRank[col], side: 'black' }
  }
  return board
}

function squareToPosition(square) {
  return {
    col: FILES.indexOf(square[0]),
    row: Number(square[1]) - 1
  }
}

function promotionType(code) {
  return {
    q: 'queen',
    r: 'rook',
    b: 'bishop',
    n: 'knight'
  }[code] || 'queen'
}

export function replayGame(moves) {
  const board = createInitialBoard()
  const captures = []
  let lastMove = null

  for (const uci of moves) {
    const from = uci.slice(0, 2)
    const to = uci.slice(2, 4)
    const promotion = uci[4]
    const piece = board[from]
    if (!piece) continue

    const fromPos = squareToPosition(from)
    const toPos = squareToPosition(to)

    let capturedPiece = board[to]

    if (
      !capturedPiece &&
      piece.type === 'pawn' &&
      fromPos.col !== toPos.col &&
      lastMove?.doublePawn &&
      lastMove.to === to
    ) {
      const victimSquare = `${FILES[toPos.col]}${fromPos.row + 1}`
      capturedPiece = board[victimSquare]
      if (capturedPiece) delete board[victimSquare]
    }

    delete board[from]
    board[to] = {
      type: promotion ? promotionType(promotion) : piece.type,
      side: piece.side
    }

    if (piece.type === 'king' && from[0] === 'e' && Math.abs(toPos.col - 4) === 2) {
      const kingside = toPos.col === 6
      const rookFrom = `${kingside ? 'h' : 'a'}${from[1]}`
      const rookTo = `${kingside ? 'f' : 'd'}${from[1]}`
      const rook = board[rookFrom]
      if (rook) {
        delete board[rookFrom]
        board[rookTo] = rook
      }
    }

    if (capturedPiece) {
      captures.push({
        type: capturedPiece.type,
        side: capturedPiece.side,
        capturedBy: piece.side,
        order: captures.length
      })
    }

    lastMove = {
      doublePawn:
        piece.type === 'pawn' && Math.abs(toPos.row - fromPos.row) === 2,
      to
    }
  }

  return { board, captures }
}

export function boardToPlacements(board) {
  return Object.entries(board).map(([square, piece]) => {
    const { col, row } = squareToPosition(square)
    return { ...piece, col, row, square }
  })
}
